"""
Parcours complets (PostgreSQL requis, cf. TEST_DATABASE_URL) : connexion Discord,
droits d'administration, gestion et lecture publique des actualités.
Seul Discord est simulé ; le reste passe par la vraie base.
"""

from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qs, urlparse

import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg.rows import dict_row

from app.core.config import settings
from app.db.init_db import init_db
from app.db.session import get_conn
from app.main import app
from app.services import discord

from .conftest import requires_postgres

pytestmark = requires_postgres

ADMIN_ID = "111111111111111111"
MEMBER_ID = "222222222222222222"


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
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    discord_id: str,
    name: str,
    *,
    next: str | None = None,
) -> str:
    """
    Déroule le parcours Discord (simulé) et renvoie la destination finale.

    Un premier Discord jamais vu passe par la confirmation d'inscription
    (`pending=1`) avant que le compte existe : ce détour est suivi tout seul,
    comme un vrai navigateur qui clique le bouton de confirmation.
    """
    monkeypatch.setattr(
        discord, "fetch_profile", lambda code: discord.DiscordProfile(discord_id, name)
    )
    start = client.get("/api/auth/discord/login", params={"next": next} if next else {})
    assert start.status_code == 302
    nonce = parse_qs(urlparse(start.headers["location"]).query)["state"][0]
    back = client.get("/api/auth/discord/callback", params={"code": "c", "state": nonce})
    assert back.status_code == 302
    if back.headers["location"] == "/connexion?pending=1":
        back = client.get("/api/auth/discord/complete-signup")
        assert back.status_code == 302
    return back.headers["location"]


def post_payload(**overrides: object) -> dict[str, object]:
    return {"title": "Le Cercle ouvre sa saison", "body": "Bienvenue.", **overrides}


def now_plus(**delta: float) -> str:
    return (datetime.now(UTC) + timedelta(**delta)).isoformat()


# --- Connexion / inscription -------------------------------------------------


def test_inscription_cree_le_compte_et_ouvre_la_session(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, db_conn: psycopg.Connection
) -> None:
    assert client.get("/api/auth/me").json() == {"user": None}
    assert sign_in(client, monkeypatch, MEMBER_ID, "Nova") == "/"

    me = client.get("/api/auth/me").json()["user"]
    assert (me["display_name"], me["is_admin"]) == ("Nova", False)
    row = db_conn.execute("SELECT * FROM users WHERE discord_id = %s", (MEMBER_ID,)).fetchone()
    assert row is not None
    assert row["terms_accepted_at"] is not None
    assert row["terms_version"] == settings.terms_version
    assert row["is_approved"] is True


def test_cookie_de_session_est_httponly(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(
        discord, "fetch_profile", lambda code: discord.DiscordProfile(MEMBER_ID, "Nova")
    )
    start = client.get("/api/auth/discord/login")
    nonce = parse_qs(urlparse(start.headers["location"]).query)["state"][0]
    back = client.get("/api/auth/discord/callback", params={"code": "c", "state": nonce})
    assert back.headers["location"] == "/connexion?pending=1"  # Discord jamais vu
    back = client.get("/api/auth/discord/complete-signup")
    session_cookie = next(
        value for value in back.headers.get_list("set-cookie") if value.startswith("lc_session=")
    )
    assert "HttpOnly" in session_cookie and "SameSite=lax" in session_cookie


def test_rien_n_est_cree_avant_la_confirmation_explicite(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, db_conn: psycopg.Connection
) -> None:
    """
    Un Discord jamais vu ne crée PAS le compte tout de suite : la personne voit
    d'abord son pseudo Discord sur une page de confirmation (`/discord/pending`)
    et doit explicitement la valider (`/discord/complete-signup`) - jamais de
    compte créé sans ce geste, même si le reste du parcours a déjà eu lieu.
    """
    monkeypatch.setattr(
        discord, "fetch_profile", lambda code: discord.DiscordProfile(MEMBER_ID, "Nova")
    )
    start = client.get("/api/auth/discord/login")
    nonce = parse_qs(urlparse(start.headers["location"]).query)["state"][0]
    back = client.get("/api/auth/discord/callback", params={"code": "c", "state": nonce})
    assert back.headers["location"] == "/connexion?pending=1"
    assert client.get("/api/auth/me").json() == {"user": None}
    assert db_conn.execute("SELECT count(*) AS n FROM users").fetchone()["n"] == 0

    assert client.get("/api/auth/discord/pending").json() == {
        "display_name": "Nova",
        "avatar_url": None,
    }

    done = client.get("/api/auth/discord/complete-signup")
    assert done.headers["location"] == "/"
    assert client.get("/api/auth/me").json()["user"]["display_name"] == "Nova"
    assert db_conn.execute("SELECT count(*) AS n FROM users").fetchone()["n"] == 1


def test_confirmation_sans_rien_en_attente_est_refusee(client: TestClient) -> None:
    assert client.get("/api/auth/discord/pending").status_code == 404
    response = client.get("/api/auth/discord/complete-signup")
    assert response.headers["location"] == "/connexion?error=state_invalid"


def test_reconnexion_resynchronise_le_pseudo(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, db_conn: psycopg.Connection
) -> None:
    sign_in(client, monkeypatch, MEMBER_ID, "Ancien pseudo")
    sign_in(client, monkeypatch, MEMBER_ID, "Nouveau pseudo")
    rows = db_conn.execute("SELECT display_name FROM users").fetchall()
    assert rows == [{"display_name": "Nouveau pseudo"}]


def test_etat_oauth_invalide_refuse(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        discord, "fetch_profile", lambda code: discord.DiscordProfile(MEMBER_ID, "Nova")
    )
    client.get("/api/auth/discord/login")
    forged = client.get("/api/auth/discord/callback", params={"code": "c", "state": "forge"})
    assert forged.headers["location"] == "/connexion?error=state_invalid"
    # Sans passer par /login (pas de cookie d'état) : refusé aussi.
    other = TestClient(app, follow_redirects=False)
    direct = other.get("/api/auth/discord/callback", params={"code": "c", "state": "x"})
    assert direct.headers["location"] == "/connexion?error=state_invalid"
    assert client.get("/api/auth/me").json() == {"user": None}


def test_refus_chez_discord_et_panne_discord(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    denied = client.get("/api/auth/discord/callback", params={"error": "access_denied"})
    assert denied.headers["location"] == "/connexion?error=discord_denied"

    def broken(code: str) -> discord.DiscordProfile:
        raise discord.DiscordError("panne")

    monkeypatch.setattr(discord, "fetch_profile", broken)
    start = client.get("/api/auth/discord/login")
    nonce = parse_qs(urlparse(start.headers["location"]).query)["state"][0]
    back = client.get("/api/auth/discord/callback", params={"code": "c", "state": nonce})
    assert back.headers["location"] == "/connexion?error=discord_unavailable"


def test_compte_non_approuve_se_connecte_quand_meme(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, db_conn: psycopg.Connection
) -> None:
    """is_approved reste en base (point ouvert du DAT) mais ne bloque plus la
    connexion : aucune fonctionnalité du Lot 1 n'en dépend pour l'instant."""
    sign_in(client, monkeypatch, MEMBER_ID, "Nova")
    client.post("/api/auth/logout")
    db_conn.execute("UPDATE users SET is_approved = false")
    destination = sign_in(client, monkeypatch, MEMBER_ID, "Nova")
    assert destination == "/"
    assert client.get("/api/auth/me").json()["user"]["display_name"] == "Nova"


def test_deconnexion_efface_la_session(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    sign_in(client, monkeypatch, MEMBER_ID, "Nova")
    assert client.post("/api/auth/logout").status_code == 204
    assert client.get("/api/auth/me").json() == {"user": None}


def test_retour_vers_la_page_demandee_et_jamais_vers_un_site_externe(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    for asked, expected in (
        ("/admin/actualites", "/admin/actualites"),
        ("//evil.example", "/admin"),
    ):
        assert sign_in(client, monkeypatch, ADMIN_ID, "Aton", next=asked) == expected


# --- Droits ---------------------------------------------------------------


def test_admin_promu_depuis_la_configuration(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert sign_in(client, monkeypatch, ADMIN_ID, "Aton") == "/admin"
    assert client.get("/api/auth/me").json()["user"]["is_admin"] is True


def test_visiteur_et_membre_n_accedent_pas_a_l_administration(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert client.get("/api/admin/posts").status_code == 401
    assert client.post("/api/admin/posts", json=post_payload()).status_code == 401

    sign_in(client, monkeypatch, MEMBER_ID, "Nova")
    assert client.get("/api/admin/posts").status_code == 403
    assert client.post("/api/admin/posts", json=post_payload()).status_code == 403
    assert client.delete("/api/admin/posts/00000000-0000-0000-0000-000000000000").status_code == 403


def test_droit_retire_en_base_prend_effet_immediatement(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, db_conn: psycopg.Connection
) -> None:
    # Administrateur nommé en base (pas dans ADMIN_DISCORD_IDS : ceux-là le restent toujours).
    sign_in(client, monkeypatch, MEMBER_ID, "Nova")
    db_conn.execute("UPDATE users SET is_admin = true")
    assert client.get("/api/admin/posts").status_code == 200
    db_conn.execute("UPDATE users SET is_admin = false")
    assert client.get("/api/admin/posts").status_code == 403


# --- Actualités -----------------------------------------------------------


def test_cycle_de_vie_d_une_actualite(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")

    created = client.post("/api/admin/posts", json=post_payload(category="Communauté"))
    assert created.status_code == 201
    post = created.json()
    assert post["slug"] == "le-cercle-ouvre-sa-saison"
    assert post["author"] == "Aton" and post["published_at"] is None

    # Brouillon : invisible du public.
    assert client.get("/api/posts").json() == {"items": [], "total": 0}
    assert client.get(f"/api/posts/{post['slug']}").status_code == 404

    published = client.put(
        f"/api/admin/posts/{post['id']}",
        json=post_payload(title="Titre modifié", published_at=now_plus(minutes=-1)),
    )
    assert published.status_code == 200
    assert published.json()["slug"] == post["slug"]  # le slug ne change pas tout seul

    listing = client.get("/api/posts").json()
    assert listing["total"] == 1
    assert listing["items"][0]["title"] == "Titre modifié"
    assert "body" not in listing["items"][0]
    detail = client.get(f"/api/posts/{post['slug']}").json()
    assert detail["body"] == "Bienvenue." and detail["author"] == "Aton"

    assert client.delete(f"/api/admin/posts/{post['id']}").status_code == 204
    assert client.get(f"/api/posts/{post['slug']}").status_code == 404
    assert client.delete(f"/api/admin/posts/{post['id']}").status_code == 404


def test_publication_programmee_invisible_jusqu_a_sa_date(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    created = client.post("/api/admin/posts", json=post_payload(published_at=now_plus(days=2)))
    assert created.status_code == 201
    assert client.get("/api/posts").json()["total"] == 0
    assert client.get(f"/api/posts/{created.json()['slug']}").status_code == 404
    # L'administration, elle, voit tout.
    assert len(client.get("/api/admin/posts").json()) == 1


def test_slugs_uniques_et_conflit_sur_slug_explicite(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    slugs = [client.post("/api/admin/posts", json=post_payload()).json()["slug"] for _ in range(3)]
    assert slugs == [
        "le-cercle-ouvre-sa-saison",
        "le-cercle-ouvre-sa-saison-2",
        "le-cercle-ouvre-sa-saison-3",
    ]

    conflict = client.post("/api/admin/posts", json=post_payload(slug="le-cercle-ouvre-sa-saison"))
    assert conflict.status_code == 409

    other = client.post("/api/admin/posts", json=post_payload(title="Autre")).json()
    taken = client.put(
        f"/api/admin/posts/{other['id']}", json=post_payload(slug="le-cercle-ouvre-sa-saison-2")
    )
    assert taken.status_code == 409
    renamed = client.put(
        f"/api/admin/posts/{other['id']}", json=post_payload(slug="nouvelle-adresse")
    )
    assert renamed.json()["slug"] == "nouvelle-adresse"


def test_post_video_et_filtre_par_format(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    published = now_plus(minutes=-5)
    client.post("/api/admin/posts", json=post_payload(published_at=published))
    video = client.post(
        "/api/admin/posts",
        json={
            "title": "Notre dernier match",
            "format": "video",
            "video_url": "https://youtu.be/dQw4w9WgXcQ",
            "published_at": published,
        },
    )
    assert video.status_code == 201 and video.json()["body"] == ""

    assert client.get("/api/posts").json()["total"] == 2
    only_videos = client.get("/api/posts", params={"format": "video"}).json()
    assert [item["format"] for item in only_videos["items"]] == ["video"]
    detail = client.get(f"/api/posts/{video.json()['slug']}").json()
    assert detail["video_url"] == "https://youtu.be/dQw4w9WgXcQ"
    assert client.get("/api/posts", params={"format": "podcast"}).status_code == 422


def test_pagination_et_ordre_du_plus_recent_au_plus_ancien(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    for index in range(5):
        client.post(
            "/api/admin/posts",
            json=post_payload(title=f"Actu {index}", published_at=now_plus(hours=-(10 - index))),
        )
    first = client.get("/api/posts", params={"limit": 2}).json()
    second = client.get("/api/posts", params={"limit": 2, "offset": 2}).json()
    assert first["total"] == 5
    assert [i["title"] for i in first["items"]] == ["Actu 4", "Actu 3"]
    assert [i["title"] for i in second["items"]] == ["Actu 2", "Actu 1"]
    assert client.get("/api/posts", params={"limit": 500}).status_code == 422


def test_validation_refuse_les_contenus_dangereux_ou_incoherents(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    for bad in (
        post_payload(cover_url="javascript:alert(1)"),
        post_payload(body="   "),
        {"title": "Vidéo sans lien", "format": "video"},
        post_payload(published_at="2026-09-19T10:00:00"),
    ):
        assert client.post("/api/admin/posts", json=bad).status_code == 422, bad


def test_suppression_du_compte_auteur_conserve_le_post_sans_auteur(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, db_conn: psycopg.Connection
) -> None:
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    created = client.post("/api/admin/posts", json=post_payload(published_at=now_plus(minutes=-1)))
    db_conn.execute("DELETE FROM users WHERE discord_id = %s", (ADMIN_ID,))
    assert client.get(f"/api/posts/{created.json()['slug']}").json()["author"] is None
