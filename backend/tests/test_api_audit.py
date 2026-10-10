"""
Journal d'audit (PostgreSQL requis, cf. TEST_DATABASE_URL) : ce qui est enregistré, avec le
texte avant/après, qui peut le lire, la purge et l'anonymisation (RGPD).
"""

from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.services import audit, riot_api, riot_queue

from .conftest import ADMIN_ID, MEMBER_ID, requires_postgres, sign_in

OTHER_ID = "333333333333333333"

pytestmark = requires_postgres


def test_diff_ne_garde_que_les_champs_modifies() -> None:
    before = {"quote": "Focus", "highlight": None, "tags": ["a"]}
    after = {"quote": "Autre", "highlight": "", "tags": ["a"]}
    assert audit.diff(before, after, ("quote", "highlight", "tags")) == {
        "quote": {"avant": "Focus", "apres": "Autre"}
    }
    assert audit.diff(None, {"quote": "x"}, ("quote",)) == {"quote": {"avant": None, "apres": "x"}}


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


def journal(client: TestClient, **params: Any) -> dict[str, Any]:
    response = client.get("/api/admin/audit", params=params)
    assert response.status_code == 200, response.text
    return response.json()


def test_le_journal_est_reserve_aux_administrateurs(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, db_conn
) -> None:
    assert client.get("/api/admin/audit").status_code == 401
    sign_in(client, monkeypatch, MEMBER_ID, "Membre")
    assert client.get("/api/admin/audit").status_code == 403
    # Même un manager général (droits sur les équipes et joueurs) ne peut pas le lire.
    db_conn.execute(  # sa fiche existe depuis l'inscription
        "UPDATE players SET admin_roles = %s WHERE discord_id = %s", (["manager"], MEMBER_ID)
    )
    assert client.get("/api/admin/teams").status_code == 200
    assert client.get("/api/admin/audit").status_code == 403


def test_texte_vulgaire_du_recit_lisible_avant_apres(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Le cas de modération : un joueur change lui-même sa phrase signature."""
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    created = client.post(
        "/api/admin/players", json={"handle": "R-One", "discord_id": MEMBER_ID, "quote": "Focus"}
    )
    assert created.status_code == 201
    client.post("/api/auth/logout")

    sign_in(client, monkeypatch, MEMBER_ID, "R-One (Discord)")
    assert client.put("/api/players/me/story", json={"quote": "gros mot ici"}).status_code == 200
    # Aucun changement réel : rien à journaliser de plus.
    assert client.put("/api/players/me/story", json={"quote": "gros mot ici"}).status_code == 200
    client.post("/api/auth/logout")

    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    found = journal(client, q="gros mot")
    assert found["total"] == 1
    entry = found["items"][0]
    assert (entry["actor_label"], entry["actor_role"]) == ("R-One (Discord)", "player")
    assert (entry["action"], entry["entity_type"], entry["entity_label"]) == (
        "update",
        "player",
        "R-One",
    )
    assert entry["changes"] == {"quote": {"avant": "Focus", "apres": "gros mot ici"}}
    # Le total compte la création par l'administrateur et l'unique modification du joueur.
    assert journal(client, entity_type="player")["total"] == 2
    assert journal(client, action="create")["items"][0]["actor_role"] == "admin"


def test_equipes_joueurs_et_rattachements_sont_journalises(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    team = client.post("/api/admin/teams", json={"name": "Alpha", "division": "LFL2"}).json()
    client.put(f"/api/admin/teams/{team['id']}", json={"name": "Alpha", "division": "LFL"})
    player = client.post("/api/admin/players", json={"handle": "Zed"}).json()
    body = {"handle": "Zed", "team_ids": [team["id"]], "position": "mid"}
    assert client.put(f"/api/admin/players/{player['id']}", json=body).status_code == 200
    account = client.post(
        "/api/admin/riot/accounts", json={"riot_id": "Zed#EUW", "player_id": player["id"]}
    ).json()
    client.delete(f"/api/admin/riot/accounts/{account['id']}")
    client.delete(f"/api/admin/players/{player['id']}")
    client.delete(f"/api/admin/teams/{team['id']}")

    items = journal(client)["items"]  # du plus récent au plus ancien
    assert [(i["action"], i["entity_type"]) for i in items] == [
        ("delete", "team"),
        ("delete", "player"),
        ("delete", "riot_account"),
        ("link", "riot_account"),
        ("update", "player"),
        ("create", "player"),
        ("update", "team"),
        ("create", "team"),
    ]
    by_key = {(i["action"], i["entity_type"]): i for i in items}
    assert by_key["update", "team"]["changes"] == {"division": {"avant": "LFL2", "apres": "LFL"}}
    assert by_key["update", "player"]["changes"]["team_name"] == {"avant": None, "apres": "Alpha"}
    assert by_key["link", "riot_account"]["changes"]["player_handle"] == {
        "avant": None,
        "apres": "Zed",
    }


def test_droits_accordes_et_admins_nommes_sont_journalises(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    sign_in(client, monkeypatch, OTHER_ID, "Bob")
    client.post("/api/auth/logout")
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    assert (
        client.put(f"/api/admin/people/{OTHER_ID}/roles", json={"roles": ["editor"]}).status_code
        == 200
    )
    assert (
        client.put(f"/api/admin/people/{OTHER_ID}/admin", json={"is_admin": True}).status_code
        == 200
    )

    items = journal(client, entity_type="permissions")["items"]
    assert [i["action"] for i in items] == ["admin", "roles"]
    assert items[1]["changes"] == {"roles": {"avant": [], "apres": ["editor"]}}
    assert items[0]["changes"] == {"is_admin": {"avant": False, "apres": True}}
    assert items[0]["entity_label"] == "Bob"


def test_purge_et_anonymisation(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, db_conn
) -> None:
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    client.post("/api/admin/teams", json={"name": "Alpha"})
    user = db_conn.execute("SELECT id FROM users WHERE discord_id = %s", (ADMIN_ID,)).fetchone()

    db_conn.execute("UPDATE audit_logs SET created_at = now() - interval '400 days'")
    assert audit.purge_expired(db_conn) == 1  # 12 mois par défaut
    assert journal(client)["total"] == 0

    client.post("/api/admin/teams", json={"name": "Beta"})
    assert audit.anonymize_actor(db_conn, user["id"]) == 1
    entry = journal(client)["items"][0]
    assert entry["actor_label"] == audit.ANONYMIZED_LABEL
    assert entry["entity_label"] == "Beta"  # la trace de ce qui a changé reste


def test_echec_du_journal_ne_fait_pas_echouer_laction(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, db_conn
) -> None:
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    db_conn.execute("DROP TABLE audit_logs")
    assert client.post("/api/admin/teams", json={"name": "Alpha"}).status_code == 201


# --- Contenu du site : actualités, événements, partenaires, créateurs -------------

CONTENT_TYPES = "post,event,partner,creator"
STARTS_AT = "2026-11-01T18:00:00+00:00"


def test_le_contenu_du_site_est_journalise_avec_son_auteur(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")

    post = client.post("/api/admin/posts", json={"title": "Saison 1", "body": "Bienvenue"}).json()
    client.put(
        f"/api/admin/posts/{post['id']}", json={"title": "Saison 1", "body": "Bienvenue à tous"}
    )
    client.put(  # rien ne change : rien n'est journalisé
        f"/api/admin/posts/{post['id']}", json={"title": "Saison 1", "body": "Bienvenue à tous"}
    )
    client.delete(f"/api/admin/posts/{post['id']}")

    partner = client.post("/api/admin/partners", json={"name": "Logi", "tier": "official"}).json()
    client.put(f"/api/admin/partners/{partner['id']}", json={"name": "Logi", "tier": "title"})
    client.delete(f"/api/admin/partners/{partner['id']}")

    creator = client.post(
        "/api/admin/creators", json={"handle": "Kaï", "twitch_login": "kai_lol"}
    ).json()
    client.put(
        f"/api/admin/creators/{creator['id']}",
        json={"handle": "Kaï", "twitch_login": "kai_lol", "game": "League of Legends"},
    )
    client.put(f"/api/admin/creators/{creator['id']}/live", json={"is_live": True})
    client.delete(f"/api/admin/creators/{creator['id']}")

    items = journal(client, entity_type=CONTENT_TYPES)["items"]
    assert [(i["action"], i["entity_type"]) for i in items] == [
        ("delete", "creator"),
        ("update", "creator"),  # bascule « en direct »
        ("update", "creator"),
        ("create", "creator"),
        ("delete", "partner"),
        ("update", "partner"),
        ("create", "partner"),
        ("delete", "post"),
        ("update", "post"),
        ("create", "post"),
    ]
    assert {i["actor_label"] for i in items} == {"Aton"}
    assert {i["actor_role"] for i in items} == {"admin"}
    by_key = {(i["action"], i["entity_type"]): i for i in items if i["action"] != "update"}
    assert by_key["create", "post"]["entity_label"] == "Saison 1"
    update_post = next(i for i in items if (i["action"], i["entity_type"]) == ("update", "post"))
    assert update_post["changes"] == {"body": {"avant": "Bienvenue", "apres": "Bienvenue à tous"}}
    update_partner = next(
        i for i in items if (i["action"], i["entity_type"]) == ("update", "partner")
    )
    assert update_partner["changes"] == {"tier": {"avant": "official", "apres": "title"}}
    # La suppression garde le dernier état de la fiche : on sait ce qui a disparu.
    assert by_key["delete", "creator"]["changes"]["twitch_login"] == {
        "avant": "kai_lol",
        "apres": None,
    }
    live = items[1]
    assert live["changes"] == {"is_live": {"avant": False, "apres": True}}


def test_evenement_phases_podium_et_seulement_les_matchs_modifies(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    match = {"round_no": 1, "match_no": 1, "a_name": "Alpha", "b_name": "Bravo"}
    body = {
        "title": "Open du Cercle",
        "starts_at": STARTS_AT,
        "stages": [{"name": "Finale", "format": "single_elimination", "matches": [match]}],
    }
    event = client.post("/api/admin/events", json=body)
    assert event.status_code == 201, event.text
    event_id = event.json()["id"]

    scored = {**match, "a_score": 2, "b_score": 1}
    body["stages"] = [{"name": "Finale", "format": "single_elimination", "matches": [scored]}]
    body["results"] = [{"place": 1, "name": "Alpha"}]
    assert client.put(f"/api/admin/events/{event_id}", json=body).status_code == 200
    # Même contenu : pas de nouvelle ligne.
    assert client.put(f"/api/admin/events/{event_id}", json=body).status_code == 200
    assert client.delete(f"/api/admin/events/{event_id}").status_code == 204

    items = journal(client, entity_type="event")["items"]
    assert [i["action"] for i in items] == ["delete", "update", "create"]
    created, updated, deleted = items[2], items[1], items[0]
    assert created["entity_label"] == "Open du Cercle"
    assert created["changes"]["phases"]["apres"] == ["Finale (élimination directe) : 1 matchs"]
    assert set(updated["changes"]) == {"podium", "matchs"}
    assert updated["changes"]["podium"] == {"avant": [], "apres": ["1. Alpha"]}
    assert updated["changes"]["matchs"] == {
        "avant": ["Finale · winners · tour 1, match 1 : Alpha vs Bravo"],
        "apres": ["Finale · winners · tour 1, match 1 : Alpha 2-1 Bravo (vainqueur : A)"],
    }
    assert deleted["changes"]["title"] == {"avant": "Open du Cercle", "apres": None}


def test_actualite_de_la_communaute_journalisee_au_nom_du_joueur(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, db_conn
) -> None:
    sign_in(client, monkeypatch, OTHER_ID, "Kaï")
    db_conn.execute(  # sa fiche existe depuis l'inscription ; certifiée, il peut écrire
        "UPDATE players SET is_approved = true WHERE discord_id = %s", (OTHER_ID,)
    )
    post = client.post("/api/community/posts", json={"title": "Mon récit", "body": "gros mot"})
    assert post.status_code == 201, post.text
    post_id = post.json()["id"]
    client.put(
        f"/api/community/posts/{post_id}",
        json={"title": "Mon récit", "body": "gros mot", "submit": True},
    )
    client.delete(f"/api/community/posts/{post_id}")
    client.post("/api/auth/logout")

    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    items = journal(client, entity_type="post", actor="Kaï")["items"]
    assert [i["action"] for i in items] == ["delete", "update", "create"]
    assert {i["actor_role"] for i in items} == {"player"}
    assert items[1]["changes"] == {"review_status": {"avant": "draft", "apres": "pending"}}
    # Le texte saisi reste retrouvable par la recherche, même après suppression de l'actualité.
    assert journal(client, q="gros mot")["total"] == 2


def test_filtres_par_auteur_par_rubrique_et_liste_des_auteurs(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, db_conn
) -> None:
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    client.post("/api/admin/partners", json={"name": "Logi"})
    client.post("/api/admin/teams", json={"name": "Alpha"})
    client.post("/api/auth/logout")

    sign_in(client, monkeypatch, OTHER_ID, "Bob")
    db_conn.execute(
        "UPDATE players SET admin_roles = %s WHERE discord_id = %s", (["editor"], OTHER_ID)
    )
    assert (
        client.post("/api/admin/posts", json={"title": "News", "body": "Texte"}).status_code == 201
    )
    client.post("/api/auth/logout")

    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    assert journal(client, entity_type=CONTENT_TYPES)["total"] == 2  # l'équipe est exclue
    assert journal(client, entity_type="post,partner", actor="Bob")["total"] == 1
    assert journal(client, actor="Aton")["total"] == 2
    assert journal(client, actor="Personne")["total"] == 0
    assert journal(client, entity_type="post")["items"][0]["actor_role"] == "editor"

    actors = client.get("/api/admin/audit/actors").json()
    assert actors == [
        {"actor_label": "Aton", "count": 2},
        {"actor_label": "Bob", "count": 1},
    ]
    client.post("/api/auth/logout")
    assert client.get("/api/admin/audit/actors").status_code == 401
