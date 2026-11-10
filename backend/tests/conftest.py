import os
import uuid
from collections.abc import Iterator
from urllib.parse import parse_qs, urlparse

import httpx
import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg.conninfo import make_conninfo
from psycopg.rows import dict_row

from app.core.config import settings
from app.db.init_db import init_db
from app.db.session import get_conn
from app.main import app
from app.services import coaching_stripe_api, discord

TEST_DATABASE_URL = os.getenv("TEST_DATABASE_URL")

requires_postgres = pytest.mark.skipif(
    not TEST_DATABASE_URL, reason="TEST_DATABASE_URL non défini (PostgreSQL requis)"
)


@pytest.fixture(autouse=True)
def no_real_outbound_services(monkeypatch: pytest.MonkeyPatch) -> None:
    """
    Les réglages sont lus dans le `.env` de la machine : sans ceci, lancer les tests avec un vrai
    `.env` posterait de faux messages dans les vrais salons Discord et enverrait de vrais emails.
    Un test qui veut un service configuré le fait explicitement (`monkeypatch.setattr`).
    """
    for name in (
        "discord_bot_token",
        "discord_recruitment_channel_id",
        "discord_moderation_channel_id",
        "discord_moderation_role_ids",
        "discord_ladder_bot_token",
        "discord_news_channel_id",
        "discord_news_role_ids",
        "smtp_host",
        "recruitment_email_to",
        "riot_api_key",
        "twitch_client_id",
        "twitch_client_secret",
        "stripe_secret_key",
        "stripe_connect_webhook_secret",
        "discord_coaching_alerts_channel_id",
    ):
        monkeypatch.setattr(settings, name, "")
    monkeypatch.setattr(settings, "coaching_public", False)
    monkeypatch.setattr(settings, "coaching_allow_self_booking", False)

    # Aucun appel réel à Stripe : un test qui en a besoin installe son faux transport.
    def refuse(request: httpx.Request) -> httpx.Response:
        raise AssertionError(f"appel Stripe non simulé : {request.method} {request.url}")

    monkeypatch.setattr(coaching_stripe_api, "_transport", httpx.MockTransport(refuse))


@pytest.fixture
def isolated_db_url() -> Iterator[str]:
    """
    URL d'une base dont `search_path` pointe sur un schéma jetable (vide),
    supprimé à la fin : la base indiquée par TEST_DATABASE_URL n'est pas polluée.
    """
    if not TEST_DATABASE_URL:
        pytest.skip("TEST_DATABASE_URL non défini (PostgreSQL requis)")
    schema = f"test_{uuid.uuid4().hex[:10]}"
    with psycopg.connect(TEST_DATABASE_URL, autocommit=True) as admin:
        admin.execute(f"CREATE SCHEMA {schema}")
        try:
            yield make_conninfo(TEST_DATABASE_URL, options=f"-c search_path={schema}")
        finally:
            admin.execute(f"DROP SCHEMA {schema} CASCADE")


@pytest.fixture
def db_conn(isolated_db_url: str) -> Iterator[psycopg.Connection]:
    """Connexion de vérification (lignes en dict) sur le schéma jetable."""
    with psycopg.connect(isolated_db_url, row_factory=dict_row, autocommit=True) as conn:
        yield conn


ADMIN_ID = "111111111111111111"
MEMBER_ID = "222222222222222222"


@pytest.fixture
def client(isolated_db_url: str, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    """Client HTTP branché sur le schéma jetable ; seul Discord est simulé (cf. `sign_in`)."""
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
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    discord_id: str,
    name: str,
    avatar_url: str | None = None,
) -> None:
    """
    Ouvre une session en simulant le parcours Discord : un premier Discord inconnu
    passe par la confirmation d'inscription (`pending=1`), comme un vrai navigateur.
    """
    monkeypatch.setattr(
        discord,
        "fetch_profile",
        lambda code: discord.DiscordProfile(discord_id, name, avatar_url=avatar_url),
    )
    start = client.get("/api/auth/discord/login")
    nonce = parse_qs(urlparse(start.headers["location"]).query)["state"][0]
    callback = client.get("/api/auth/discord/callback", params={"code": "c", "state": nonce})
    if "pending=1" in callback.headers["location"]:
        client.get("/api/auth/discord/complete-signup")
