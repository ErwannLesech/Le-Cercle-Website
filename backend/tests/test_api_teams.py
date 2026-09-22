"""
Équipes et joueurs par l'API (PostgreSQL requis, cf. TEST_DATABASE_URL) :
effectif public, adresses (slug), et ce qui survit à une suppression.
"""

from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.services import riot_api, riot_queue

from .conftest import ADMIN_ID, MEMBER_ID, requires_postgres, sign_in

pytestmark = requires_postgres


@pytest.fixture
def admin(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    return client


@pytest.fixture(autouse=True)
def riot_simule(monkeypatch: pytest.MonkeyPatch) -> None:
    """Ajouter un compte Riot demande un appel à Riot : on le simule, sans file."""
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


def create_team(admin: TestClient, **overrides: Any) -> dict[str, Any]:
    response = admin.post("/api/admin/teams", json={"name": "Le Cercle", **overrides})
    assert response.status_code == 201, response.text
    return response.json()


def create_player(admin: TestClient, **overrides: Any) -> dict[str, Any]:
    response = admin.post("/api/admin/players", json={"handle": "R-One", **overrides})
    assert response.status_code == 201, response.text
    return response.json()


# --- Équipes ----------------------------------------------------------------


def test_liste_publique_vide(client: TestClient) -> None:
    assert client.get("/api/teams").json() == []


def test_creation_avec_adresse_deduite_du_nom(admin: TestClient) -> None:
    team = create_team(admin, name="Le Cercle Académie", division="LFL2")
    assert team["slug"] == "le-cercle-academie"
    assert (team["game"], team["division"], team["player_count"]) == (
        "League of Legends",
        "LFL2",
        0,
    )


def test_deux_equipes_de_meme_nom_ont_des_adresses_distinctes(admin: TestClient) -> None:
    assert create_team(admin)["slug"] == "le-cercle"
    assert create_team(admin)["slug"] == "le-cercle-2"


def test_adresse_explicite_deja_prise(admin: TestClient) -> None:
    create_team(admin, slug="academie")
    response = admin.post("/api/admin/teams", json={"name": "Autre", "slug": "academie"})
    assert response.status_code == 409


def test_equipe_masquee_absente_du_site(admin: TestClient) -> None:
    hidden = create_team(admin, is_visible=False)
    assert admin.get("/api/teams").json() == []
    assert admin.get(f"/api/teams/{hidden['slug']}").status_code == 404
    assert len(admin.get("/api/admin/teams").json()) == 1


# --- Effectif ---------------------------------------------------------------


def test_effectif_ordonne_par_poste(admin: TestClient) -> None:
    team = create_team(admin)
    for handle, position in [
        ("Support", "support"),
        ("Top", "top"),
        ("Coach", "coach"),
        ("Mid", "mid"),
    ]:
        create_player(admin, handle=handle, position=position, team_id=team["id"])
    remplacant = create_player(
        admin, handle="Doublure", position="top", team_id=team["id"], is_substitute=True
    )

    [listed] = admin.get("/api/teams").json()

    assert [player["handle"] for player in listed["players"]] == [
        "Top",
        "Mid",
        "Support",
        "Coach",
        "Doublure",
    ]
    assert listed["players"][-1]["id"] == remplacant["id"]


def test_rang_du_compte_principal_visible_sur_la_fiche(
    admin: TestClient, db_conn: Any
) -> None:
    team = create_team(admin)
    player = create_player(admin, team_id=team["id"], position="jungle")
    account = admin.post(
        "/api/admin/riot/accounts",
        json={"riot_id": "R-One#EUW", "player_id": player["id"], "is_main": True},
    ).json()
    db_conn.execute(
        "UPDATE riot_accounts SET tier = 'DIAMOND', division = 'II' WHERE id = %s",
        (account["id"],),
    )

    [listed] = admin.get("/api/teams").json()
    [account_out] = listed["players"][0]["accounts"]
    assert (account_out["tier"], account_out["division"]) == ("DIAMOND", "II")
    assert account_out["emblem_url"] is not None


def test_joueur_masque_absent_du_site(admin: TestClient) -> None:
    team = create_team(admin)
    create_player(admin, team_id=team["id"], is_visible=False)
    [listed] = admin.get("/api/teams").json()
    assert listed["players"] == []
    assert len(admin.get("/api/admin/players").json()) == 1


def test_joueurs_sans_equipe(admin: TestClient) -> None:
    team = create_team(admin)
    create_player(admin, handle="Titulaire", team_id=team["id"])
    create_player(admin, handle="Coach", position="coach")

    everyone = admin.get("/api/players").json()
    alone = admin.get("/api/players", params={"without_team": True}).json()

    assert len(everyone) == 2
    assert [player["handle"] for player in alone] == ["Coach"]
    assert alone[0]["team_name"] is None


def test_fiche_d_equipe_par_adresse(admin: TestClient) -> None:
    team = create_team(admin, name="Le Cercle Académie")
    create_player(admin, team_id=team["id"])
    fetched = admin.get(f"/api/teams/{team['slug']}").json()
    assert fetched["name"] == "Le Cercle Académie"
    assert [player["handle"] for player in fetched["players"]] == ["R-One"]


def test_equipe_inconnue(client: TestClient) -> None:
    assert client.get("/api/teams/inconnue").status_code == 404


# --- Modification et suppression --------------------------------------------


def test_modification_d_un_joueur(admin: TestClient) -> None:
    player = create_player(admin)
    updated = admin.put(
        f"/api/admin/players/{player['id']}",
        json={
            "handle": "R-One",
            "position": "jungle",
            "country": "FR",
            "socials": {"twitch": "https://twitch.tv/rone"},
        },
    )
    assert updated.status_code == 200
    assert updated.json()["position"] == "jungle"
    assert updated.json()["country"] == "fr"
    assert updated.json()["socials"] == {"twitch": "https://twitch.tv/rone"}


def test_suppression_d_une_equipe_conserve_ses_joueurs(admin: TestClient) -> None:
    team = create_team(admin)
    player = create_player(admin, team_id=team["id"])

    assert admin.delete(f"/api/admin/teams/{team['id']}").status_code == 204

    [remaining] = admin.get("/api/admin/players").json()
    assert remaining["id"] == player["id"] and remaining["team_id"] is None


def test_suppression_d_un_joueur_conserve_ses_comptes_au_classement(admin: TestClient) -> None:
    player = create_player(admin)
    admin.post("/api/admin/riot/accounts", json={"riot_id": "R-One#EUW", "player_id": player["id"]})

    assert admin.delete(f"/api/admin/players/{player['id']}").status_code == 204

    [account] = admin.get("/api/ladder").json()
    assert account["riot_id"] == "R-One#EUW" and account["player"] is None


def test_joueur_inconnu(admin: TestClient) -> None:
    assert admin.get(f"/api/admin/players/{uuid4()}").status_code == 404
    assert admin.delete(f"/api/admin/players/{uuid4()}").status_code == 404


@pytest.mark.parametrize("path", ["/api/admin/teams", "/api/admin/players"])
def test_administration_reservee_aux_administrateurs(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, path: str
) -> None:
    assert client.get(path).status_code == 401
    sign_in(client, monkeypatch, MEMBER_ID, "Membre")
    assert client.get(path).status_code == 403
