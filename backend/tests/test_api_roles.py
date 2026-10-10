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

OTHER_ID = "333333333333333333"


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


def give_roles(db_conn, discord_id: str, roles: list[str]) -> None:
    """Les rôles vivent sur la fiche : on met à jour la plus ancienne, ou on en crée une."""
    updated = db_conn.execute(
        """
        UPDATE players SET admin_roles = %s
        WHERE id = (SELECT id FROM players WHERE discord_id = %s ORDER BY created_at LIMIT 1)
        """,
        (roles, discord_id),
    )
    if updated.rowcount == 0:
        db_conn.execute(
            "INSERT INTO players (handle, discord_id, admin_roles) VALUES ('Staff', %s, %s)",
            (discord_id, roles),
        )


def make_staff(client, monkeypatch, db_conn, roles: list[str], discord_id: str = MEMBER_ID):
    """Ouvre une session pour un compte non admin, puis lui donne les rôles."""
    sign_in(client, monkeypatch, discord_id, "Staff")
    give_roles(db_conn, discord_id, roles)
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
            "team_ids": [alpha["id"]],
            "position": "manager",
            "discord_id": MEMBER_ID,
        },
    )
    stranger = admin.post(
        "/api/admin/players", json={"handle": "Etranger", "team_ids": [beta["id"]]}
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
            "team_ids": [beta["id"], alpha["id"]],
            "is_approved": True,
            "is_global_staff": True,
        },
    )
    assert created.status_code == 201
    body = created.json()
    assert ([t["id"] for t in body["teams"]], body["is_approved"], body["is_global_staff"]) == (
        [alpha["id"]],
        False,
        False,
    )
    # Sans aucune de ses équipes dans la liste, la création est refusée.
    assert (
        client.post(
            "/api/admin/players", json={"handle": "Perdu", "team_ids": [beta["id"]]}
        ).status_code
        == 400
    )
    # Un joueur d'une autre équipe est introuvable, en lecture comme en écriture.
    assert client.get("/api/admin/players/" + stranger["id"]).status_code == 404
    assert (
        client.put("/api/admin/players/" + stranger["id"], json={"handle": "Pirate"}).status_code
        == 404
    )
    assert client.delete("/api/admin/players/" + stranger["id"]).status_code == 404
    # Modifier un des siens ne permet ni de le sortir de son équipe, ni de l'envoyer chez un autre.
    moved = client.put(
        "/api/admin/players/" + body["id"], json={"handle": "Recrue2", "team_ids": [beta["id"]]}
    )
    assert moved.status_code == 200
    assert [t["id"] for t in moved.json()["teams"]] == [alpha["id"]]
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


def test_team_manager_of_two_teams_sees_both_and_not_the_others(
    client, monkeypatch, db_conn
) -> None:
    admin = as_admin(client, monkeypatch)
    alpha = admin.post("/api/admin/teams", json={"name": "Alpha"}).json()
    beta = admin.post("/api/admin/teams", json={"name": "Beta"}).json()
    gamma = admin.post("/api/admin/teams", json={"name": "Gamma"}).json()
    admin.post(
        "/api/admin/players",
        json={
            "handle": "Manager",
            "team_ids": [alpha["id"], beta["id"]],
            "position": "manager",
            "discord_id": MEMBER_ID,
        },
    )
    partage = admin.post(
        "/api/admin/players", json={"handle": "Partage", "team_ids": [beta["id"], gamma["id"]]}
    ).json()
    admin.post("/api/admin/players", json={"handle": "Gamma", "team_ids": [gamma["id"]]})
    client.cookies.clear()

    make_staff(client, monkeypatch, db_conn, ["team_manager"])
    assert {t["id"] for t in client.get("/api/admin/teams").json()} == {alpha["id"], beta["id"]}
    assert {p["handle"] for p in client.get("/api/admin/players").json()} == {"Manager", "Partage"}
    assert client.get("/api/admin/teams/" + gamma["id"]).status_code == 404
    # Il place un joueur dans l'une ou l'autre de ses équipes, ou les deux.
    created = client.post(
        "/api/admin/players",
        json={"handle": "Recrue", "team_ids": [beta["id"], gamma["id"], alpha["id"]]},
    ).json()
    assert [t["id"] for t in created["teams"]] == [beta["id"], alpha["id"]]
    # Un joueur partagé avec une équipe qu'il ne gère pas la garde, quoi qu'il envoie.
    moved = client.put(
        "/api/admin/players/" + partage["id"], json={"handle": "Partage", "team_ids": [alpha["id"]]}
    ).json()
    assert {t["id"] for t in moved["teams"]} == {alpha["id"], gamma["id"]}


def test_team_manager_without_team_is_refused(client, monkeypatch, db_conn) -> None:
    make_staff(client, monkeypatch, db_conn, ["team_manager"])
    assert client.get("/api/admin/players").status_code == 403


def test_permissions_page_is_admin_only(client, monkeypatch, db_conn) -> None:
    make_staff(client, monkeypatch, db_conn, ["manager"])
    assert client.get("/api/admin/roles").status_code == 403
    assert client.get("/api/admin/people?q=st").status_code == 403
    assert client.put(f"/api/admin/people/{MEMBER_ID}/roles", json={"roles": []}).status_code == 403


def test_page_lists_only_people_with_rights_and_search_finds_the_others(
    client, monkeypatch, db_conn
) -> None:
    make_staff(client, monkeypatch, db_conn, ["manager"])
    client.cookies.clear()
    sign_in(client, monkeypatch, OTHER_ID, "Simple")  # compte sans fiche ni rôle
    client.cookies.clear()

    admin = as_admin(client, monkeypatch)
    page = admin.get("/api/admin/roles").json()
    assert {r["key"] for r in page["roles"]} == set(ROLES)
    listed = {p["discord_id"]: p for p in page["people"]}
    assert set(listed) == {ADMIN_ID, MEMBER_ID}  # l'admin et le manager, pas « Simple »
    assert listed[ADMIN_ID]["is_admin"] and listed[MEMBER_ID]["roles"] == ["manager"]
    found = admin.get("/api/admin/people", params={"q": "Simp"}).json()
    assert [p["discord_id"] for p in found] == [OTHER_ID]
    assert admin.get("/api/admin/people", params={"q": "a"}).status_code == 422


def test_naming_an_account_creates_its_sheet_and_removing_all_roles_unlists_it(
    client, monkeypatch, db_conn
) -> None:
    sign_in(client, monkeypatch, OTHER_ID, "Nova")
    client.cookies.clear()
    admin = as_admin(client, monkeypatch)
    url = f"/api/admin/people/{OTHER_ID}/roles"

    named = admin.put(url, json={"roles": ["editor", "editor"]})
    assert named.status_code == 200 and named.json()["roles"] == ["editor"]
    assert named.json()["name"] == "Nova"
    sheet = db_conn.execute(
        "SELECT (SELECT count(*) FROM player_teams) AS teams, is_global_staff FROM players"
        " WHERE discord_id = %s",
        (OTHER_ID,),
    ).fetchall()
    assert sheet == [{"teams": 0, "is_global_staff": False}]  # fiche discrète
    assert OTHER_ID in {p["discord_id"] for p in admin.get("/api/admin/roles").json()["people"]}

    assert admin.put(url, json={"roles": ["roi"]}).status_code == 422
    assert admin.put("/api/admin/people/999/roles", json={"roles": []}).status_code == 404
    assert admin.put(url, json={"roles": []}).json()["roles"] == []
    assert OTHER_ID not in {p["discord_id"] for p in admin.get("/api/admin/roles").json()["people"]}


def test_editor_can_upload_media_but_plain_member_cannot(client, monkeypatch, db_conn) -> None:
    make_staff(client, monkeypatch, db_conn, [])
    plain = client.post("/api/admin/media", files={"file": ("a.png", b"x", "image/png")})
    assert plain.status_code == 403
    give_roles(db_conn, MEMBER_ID, ["editor"])
    staff = client.post("/api/admin/media", files={"file": ("a.png", b"x", "image/png")})
    assert staff.status_code != 403


def test_role_given_before_first_login_applies_at_login(client, monkeypatch) -> None:
    admin = as_admin(client, monkeypatch)
    # Membre du Discord lié par le bot : une fiche, pas encore de compte du site.
    sheet = admin.post(
        "/api/admin/players", json={"handle": "Futur", "discord_id": MEMBER_ID}
    ).json()
    person = next(p for p in admin.get("/api/admin/people", params={"q": "Fut"}).json())
    assert person["has_account"] is False
    done = admin.put(f"/api/admin/people/{MEMBER_ID}/roles", json={"roles": ["editor"]})
    assert done.status_code == 200 and done.json()["roles"] == ["editor"]
    client.cookies.clear()

    sign_in(client, monkeypatch, MEMBER_ID, "Futur")
    me = client.get("/api/auth/me").json()["user"]
    assert me["admin_roles"] == ["editor"]
    assert client.get("/api/admin/posts").status_code == 200
    assert client.get("/api/admin/partners").status_code == 403
    # La fiche ne peut pas s'auto-promouvoir par le formulaire joueur.
    assert client.put(f"/api/admin/players/{sheet['id']}", json={"handle": "X"}).status_code == 403


def test_player_form_cannot_set_roles(client, monkeypatch) -> None:
    admin = as_admin(client, monkeypatch)
    admin.post(
        "/api/admin/players",
        json={"handle": "Pirate", "discord_id": MEMBER_ID, "admin_roles": ["manager"]},
    )
    page = admin.get("/api/admin/roles").json()
    assert MEMBER_ID not in {p["discord_id"] for p in page["people"]}


def test_only_root_admins_name_administrators(client, monkeypatch, db_conn) -> None:
    sign_in(client, monkeypatch, MEMBER_ID, "Nova")
    client.cookies.clear()
    admin = as_admin(client, monkeypatch)  # ADMIN_ID figure dans ADMIN_DISCORD_IDS
    assert admin.get("/api/admin/roles").json()["can_manage_admins"] is True
    url = f"/api/admin/people/{MEMBER_ID}/admin"

    named = admin.put(url, json={"is_admin": True})
    assert named.status_code == 200 and named.json()["is_admin"] is True
    assert named.json()["is_root"] is False
    # Effet immédiat : le nouvel administrateur n'a pas à se reconnecter.
    admin.cookies.clear()
    sign_in(client, monkeypatch, MEMBER_ID, "Nova")
    me = client.get("/api/auth/me").json()["user"]
    assert me["is_admin"] is True and "posts" in me["permissions"]
    # Administrateur, mais pas principal : il ne nomme personne et ne voit pas le réglage.
    assert client.get("/api/admin/roles").json()["can_manage_admins"] is False
    assert (
        client.put(f"/api/admin/people/{OTHER_ID}/admin", json={"is_admin": True}).status_code
        == 403
    )

    client.cookies.clear()
    admin = as_admin(client, monkeypatch)
    assert admin.put(url, json={"is_admin": False}).json()["is_admin"] is False
    assert (
        admin.put(f"/api/admin/people/{ADMIN_ID}/admin", json={"is_admin": False}).status_code
        == 409
    )
    assert (
        admin.put(f"/api/admin/people/{OTHER_ID}/admin", json={"is_admin": True}).status_code == 404
    )


def test_administrator_named_before_first_login_is_promoted_at_login(
    client, monkeypatch, db_conn
) -> None:
    admin = as_admin(client, monkeypatch)
    admin.post("/api/admin/players", json={"handle": "Futur", "discord_id": MEMBER_ID})
    named = admin.put(f"/api/admin/people/{MEMBER_ID}/admin", json={"is_admin": True})
    assert named.status_code == 200 and named.json()["is_admin"] is True
    assert named.json()["has_account"] is False
    admin.cookies.clear()

    sign_in(client, monkeypatch, MEMBER_ID, "Futur")
    assert client.get("/api/auth/me").json()["user"]["is_admin"] is True
    row = db_conn.execute("SELECT admin_invited FROM players").fetchone()
    assert row["admin_invited"] is False  # invitation consommée
