"""
Rôles d'administration par l'API (PostgreSQL requis, cf. TEST_DATABASE_URL) :
rédacteur, manager général, manager d'équipe, et page Permissions réservée aux admins.
"""

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.core.permissions import PERMISSIONS, ROLES, permissions_of
from app.services import riot_api, riot_queue

from .conftest import ADMIN_ID, MEMBER_ID, sign_in


def test_role_permissions_are_known() -> None:
    for _, _, permissions in ROLES.values():
        assert permissions <= set(PERMISSIONS)


def test_admin_has_every_permission_and_unknown_role_grants_nothing() -> None:
    assert permissions_of({"is_admin": True, "admin_roles": []}) == set(PERMISSIONS)
    assert permissions_of({"is_admin": False, "admin_roles": ["disparu"]}) == set()


@pytest.fixture(autouse=True)
def riot_simule(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "riot_api_key", "RGAPI-test")
    monkeypatch.setattr(
        riot_api,
        "find_account",
        lambda game_name, tag_line, **_: {
            "puuid": f"puuid-{game_name.lower()}",
            "gameName": game_name,
            "tagLine": tag_line,
        },
    )
    monkeypatch.setattr(
        riot_queue,
        "submit",
        lambda scope, **kwargs: riot_queue.Job("test1234", scope, None, False, ""),
    )


def make_staff(client, monkeypatch, db_conn, roles: list[str], discord_id: str = MEMBER_ID):
    """Ouvre une session pour un compte non admin, puis lui donne les rôles."""
    sign_in(client, monkeypatch, discord_id, "Staff")
    db_conn.execute("UPDATE users SET admin_roles = %s WHERE discord_id = %s", (roles, discord_id))
    return client


def as_admin(client, monkeypatch) -> TestClient:
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    return client


def test_simple_member_has_no_permission(client, monkeypatch, db_conn) -> None:
    make_staff(client, monkeypatch, db_conn, [])
    me = client.get("/api/auth/me").json()["user"]
    assert me["permissions"] == [] and me["admin_roles"] == []
    assert client.get("/api/admin/posts").status_code == 403


def test_editor_reaches_posts_events_creators_only(client, monkeypatch, db_conn) -> None:
    make_staff(client, monkeypatch, db_conn, ["editor"])
    assert client.get("/api/admin/posts").status_code == 200
    assert client.get("/api/admin/events").status_code == 200
    assert client.get("/api/admin/creators").status_code == 200
    assert client.get("/api/admin/partners").status_code == 403
    assert client.get("/api/admin/teams").status_code == 403
    assert client.get("/api/admin/players").status_code == 403
    assert client.get("/api/admin/roles").status_code == 403


def test_general_manager_reaches_teams_and_players_only(client, monkeypatch, db_conn) -> None:
    make_staff(client, monkeypatch, db_conn, ["manager"])
    assert client.get("/api/admin/teams").status_code == 200
    assert client.get("/api/admin/players").status_code == 200
    assert client.post("/api/admin/teams", json={"name": "Alpha"}).status_code == 201
    assert client.get("/api/admin/posts").status_code == 403
    assert client.get("/api/admin/partners").status_code == 403


def test_visitor_gets_401(client) -> None:
    assert client.get("/api/admin/posts").status_code == 401


def test_team_manager_is_limited_to_their_team(client, monkeypatch, db_conn) -> None:
    admin = as_admin(client, monkeypatch)
    alpha = admin.post("/api/admin/teams", json={"name": "Alpha"}).json()
    beta = admin.post("/api/admin/teams", json={"name": "Beta"}).json()
    # La fiche du manager (rattachée à son Discord) fixe l'équipe qu'il gère.
    admin.post(
        "/api/admin/players",
        json={
            "handle": "Coach",
            "team_id": alpha["id"],
            "position": "manager",
            "discord_id": MEMBER_ID,
        },
    )
    stranger = admin.post(
        "/api/admin/players", json={"handle": "Etranger", "team_id": beta["id"]}
    ).json()
    client.cookies.clear()

    make_staff(client, monkeypatch, db_conn, ["team_manager"])
    # Il ne voit que sa propre équipe et ses joueurs.
    assert [t["id"] for t in client.get("/api/admin/teams").json()] == [alpha["id"]]
    assert [p["handle"] for p in client.get("/api/admin/players").json()] == ["Coach"]
    assert client.put("/api/admin/teams/" + alpha["id"], json={"name": "X"}).status_code == 403
    # Création : forcée dans son équipe, coches réservées ignorées.
    created = client.post(
        "/api/admin/players",
        json={
            "handle": "Recrue",
            "team_id": beta["id"],
            "is_approved": True,
            "is_global_staff": True,
        },
    )
    assert created.status_code == 201
    body = created.json()
    assert (body["team_id"], body["is_approved"], body["is_global_staff"]) == (
        alpha["id"],
        False,
        False,
    )
    # Un joueur d'une autre équipe est introuvable, en lecture comme en écriture.
    assert client.get("/api/admin/players/" + stranger["id"]).status_code == 404
    assert (
        client.put("/api/admin/players/" + stranger["id"], json={"handle": "Pirate"}).status_code
        == 404
    )
    assert client.delete("/api/admin/players/" + stranger["id"]).status_code == 404
    # Modifier un des siens ne permet pas de le changer d'équipe.
    moved = client.put(
        "/api/admin/players/" + body["id"], json={"handle": "Recrue2", "team_id": beta["id"]}
    )
    assert moved.status_code == 200 and moved.json()["team_id"] == alpha["id"]
    # Comptes Riot : seulement sur ses joueurs.
    ok = client.post(
        "/api/admin/riot/accounts", json={"riot_id": "Recrue#EUW", "player_id": body["id"]}
    )
    assert ok.status_code == 201, ok.text
    refused = client.post(
        "/api/admin/riot/accounts", json={"riot_id": "Autre#EUW", "player_id": stranger["id"]}
    )
    assert refused.status_code == 403
    assert client.post("/api/admin/riot/accounts", json={"riot_id": "Libre#EUW"}).status_code == 403
    assert client.post("/api/admin/riot/sync", json={"scope": "ladder"}).status_code == 403


def test_team_manager_without_team_is_refused(client, monkeypatch, db_conn) -> None:
    make_staff(client, monkeypatch, db_conn, ["team_manager"])
    assert client.get("/api/admin/players").status_code == 403


def test_permissions_page_is_admin_only(client, monkeypatch, db_conn) -> None:
    make_staff(client, monkeypatch, db_conn, ["manager"])
    assert client.get("/api/admin/roles").status_code == 403
    client.cookies.clear()

    admin = as_admin(client, monkeypatch)
    page = admin.get("/api/admin/roles").json()
    assert {r["key"] for r in page["roles"]} == set(ROLES)
    member = next(u for u in page["users"] if u["discord_id"] == MEMBER_ID)
    updated = admin.put(
        f"/api/admin/users/{member['id']}/roles", json={"roles": ["editor", "editor"]}
    )
    assert updated.status_code == 200 and updated.json()["admin_roles"] == ["editor"]
    assert (
        admin.put(f"/api/admin/users/{member['id']}/roles", json={"roles": ["roi"]}).status_code
        == 422
    )


def test_editor_can_upload_media_but_plain_member_cannot(client, monkeypatch, db_conn) -> None:
    make_staff(client, monkeypatch, db_conn, [])
    plain = client.post("/api/admin/media", files={"file": ("a.png", b"x", "image/png")})
    assert plain.status_code == 403
    db_conn.execute("UPDATE users SET admin_roles = '{editor}' WHERE discord_id = %s", (MEMBER_ID,))
    staff = client.post("/api/admin/media", files={"file": ("a.png", b"x", "image/png")})
    assert staff.status_code != 403


def test_role_given_on_player_sheet_applies_at_login(client, monkeypatch, db_conn) -> None:
    admin = as_admin(client, monkeypatch)
    sheet = admin.post(
        "/api/admin/players", json={"handle": "Futur", "discord_id": MEMBER_ID}
    ).json()
    page = admin.get("/api/admin/roles").json()
    linked = next(p for p in page["players"] if p["id"] == sheet["id"])
    assert linked["has_account"] is False and linked["admin_roles"] == []
    done = admin.put(f"/api/admin/players/{sheet['id']}/roles", json={"roles": ["editor"]})
    assert done.status_code == 200 and done.json()["admin_roles"] == ["editor"]
    assert (
        admin.put(f"/api/admin/players/{sheet['id']}/roles", json={"roles": ["roi"]}).status_code
        == 422
    )
    client.cookies.clear()

    # Première connexion de la personne : le rôle de sa fiche s'applique déjà.
    sign_in(client, monkeypatch, MEMBER_ID, "Futur")
    me = client.get("/api/auth/me").json()["user"]
    assert me["admin_roles"] == ["editor"]
    assert client.get("/api/admin/posts").status_code == 200
    assert client.get("/api/admin/partners").status_code == 403
    # La fiche ne peut pas s'auto-promouvoir par le formulaire joueur.
    assert client.put(f"/api/admin/players/{sheet['id']}", json={"handle": "X"}).status_code == 403


def test_player_form_cannot_set_roles(client, monkeypatch) -> None:
    admin = as_admin(client, monkeypatch)
    sheet = admin.post(
        "/api/admin/players",
        json={"handle": "Pirate", "discord_id": MEMBER_ID, "admin_roles": ["manager"]},
    ).json()
    page = admin.get("/api/admin/roles").json()
    assert next(p for p in page["players"] if p["id"] == sheet["id"])["admin_roles"] == []
