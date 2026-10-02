"""Import d'images depuis l'administration (PostgreSQL requis, cf. TEST_DATABASE_URL)."""

from collections.abc import Iterator
from urllib.parse import parse_qs, urlparse

import psycopg
import pytest
from fastapi.testclient import TestClient
from PIL import Image
from psycopg.rows import dict_row

from app.core.config import settings
from app.db.init_db import init_db
from app.db.session import get_conn
from app.main import app
from app.services import discord, media

from .conftest import requires_postgres

pytestmark = requires_postgres

ADMIN_ID = "111111111111111111"
MEMBER_ID = "222222222222222222"
PNG_BYTES = bytes.fromhex(
    "89504e470d0a1a0a0000000d494844520000000100000001080600000"
    "01f15c4890000000a4944415478da6360000002000155a11f68000000"
    "0049454e44ae426082"
)


@pytest.fixture
def client(isolated_db_url: str, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    init_db(isolated_db_url)

    def override_get_conn() -> Iterator[psycopg.Connection]:
        with psycopg.connect(isolated_db_url, row_factory=dict_row) as conn:
            yield conn

    app.dependency_overrides[get_conn] = override_get_conn
    monkeypatch.setattr(settings, "secret_key", "cle-de-test")
    monkeypatch.setattr(settings, "discord_client_id", "client-id")
    monkeypatch.setattr(settings, "discord_client_secret", "client-secret")
    monkeypatch.setattr(settings, "admin_discord_ids", ADMIN_ID)
    try:
        yield TestClient(app, follow_redirects=False)
    finally:
        app.dependency_overrides.clear()


def sign_in(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, discord_id: str, name: str
) -> None:
    monkeypatch.setattr(
        discord, "fetch_profile", lambda code: discord.DiscordProfile(discord_id, name)
    )
    start = client.get("/api/auth/discord/login")
    nonce = parse_qs(urlparse(start.headers["location"]).query)["state"][0]
    back = client.get("/api/auth/discord/callback", params={"code": "c", "state": nonce})
    if back.headers["location"] == "/connexion?pending=1":  # Discord jamais vu
        client.get("/api/auth/discord/complete-signup")


@pytest.fixture(autouse=True)
def _clean_uploads() -> Iterator[None]:
    before = set(media.UPLOADS_DIR.iterdir()) if media.UPLOADS_DIR.exists() else set()
    yield
    for path in set(media.UPLOADS_DIR.iterdir()) - before:
        path.unlink()


def test_upload_refuse_sans_connexion(client: TestClient) -> None:
    response = client.post(
        "/api/admin/media", files={"file": ("cover.png", PNG_BYTES, "image/png")}
    )
    assert response.status_code == 401


def test_upload_refuse_a_un_simple_membre(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    sign_in(client, monkeypatch, MEMBER_ID, "Nova")
    response = client.post(
        "/api/admin/media", files={"file": ("cover.png", PNG_BYTES, "image/png")}
    )
    assert response.status_code == 403


def test_upload_reussi_enregistre_le_fichier_et_renvoie_son_url(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    response = client.post(
        "/api/admin/media", files={"file": ("cover.png", PNG_BYTES, "image/png")}
    )
    assert response.status_code == 201
    url = response.json()["url"]
    # Réencodée en WebP, avec ses trois déclinaisons pour le srcset.
    assert url.startswith("/media/") and url.endswith(".webp")
    stem = url.removeprefix("/media/").removesuffix(".webp")
    assert Image.open(media.UPLOADS_DIR / f"{stem}.webp").format == "WEBP"
    for width in media.VARIANT_WIDTHS:
        assert (media.UPLOADS_DIR / f"{stem}-{width}.webp").exists()


def test_upload_refuse_une_extension_non_autorisee(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    response = client.post(
        "/api/admin/media", files={"file": ("script.svg", b"<svg></svg>", "image/svg+xml")}
    )
    assert response.status_code == 400


def test_upload_refuse_un_fichier_trop_volumineux(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    oversized = b"\0" * (media.MAX_UPLOAD_BYTES + 1)
    response = client.post(
        "/api/admin/media", files={"file": ("cover.png", oversized, "image/png")}
    )
    assert response.status_code == 413
