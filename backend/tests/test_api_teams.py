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

OTHER_ID = "333333333333333333"

pytestmark = requires_postgres


@pytest.fixture
def admin(client: TestClient, monkeypatch: pytest.MonkeyPatch, db_conn: Any) -> TestClient:
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    # L'inscription crée la fiche de l'administrateur ; ces tests comptent les fiches qu'ils saisissent.
    db_conn.execute("DELETE FROM players WHERE discord_id = %s", (ADMIN_ID,))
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
        create_player(admin, handle=handle, position=position, team_ids=[team["id"]])
    remplacant = create_player(
        admin, handle="Doublure", position="top", team_ids=[team["id"]], is_substitute=True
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


def test_rang_du_compte_principal_visible_sur_la_fiche(admin: TestClient, db_conn: Any) -> None:
    team = create_team(admin)
    player = create_player(admin, team_ids=[team["id"]], position="jungle")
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


def test_rangs_soloq_et_flex_servis_avec_le_joueur(admin: TestClient, db_conn: Any) -> None:
    """La fiche d'un joueur montre les deux files ; le classement, lui, reste SoloQ."""
    team = create_team(admin)
    player = create_player(admin, team_ids=[team["id"]], position="mid")
    account = admin.post(
        "/api/admin/riot/accounts",
        json={"riot_id": "R-One#EUW", "player_id": player["id"], "is_main": True},
    ).json()
    for queue, tier, division, points in [
        ("RANKED_FLEX_SR", "PLATINUM", "II", 30),
        ("RANKED_SOLO_5x5", "DIAMOND", "I", 64),
    ]:
        db_conn.execute(
            "INSERT INTO riot_ranks (account_id, queue, tier, division, league_points, wins, losses)"
            " VALUES (%s, %s, %s, %s, %s, 10, 5)",
            (account["id"], queue, tier, division, points),
        )

    [listed] = admin.get("/api/teams").json()
    [served] = listed["players"][0]["accounts"]

    # La SoloQ d'abord, la Flex ensuite.
    assert [rank["queue_key"] for rank in served["ranks"]] == ["soloq", "flex"]
    assert served["ranks"][0]["emblem_url"] is not None
    # Le classement, lui, ne charge pas les rangs par file : il lit le cache SoloQ du compte.
    assert admin.get("/api/ladder").json()[0]["ranks"] == []


def test_joueur_masque_absent_du_site(admin: TestClient) -> None:
    team = create_team(admin)
    create_player(admin, team_ids=[team["id"]], is_visible=False)
    [listed] = admin.get("/api/teams").json()
    assert listed["players"] == []
    assert len(admin.get("/api/admin/players").json()) == 1


def test_fiches_demandees_par_discord(admin: TestClient) -> None:
    """Organigramme de l'accueil : seules les fiches visibles des Discord demandés sont servies."""
    create_player(admin, handle="Aton", discord_id="111111111111111111")
    create_player(admin, handle="Masque", discord_id="222222222222222222", is_visible=False)
    create_player(admin, handle="Autre", discord_id="333333333333333333")

    ids = "111111111111111111,222222222222222222,444444444444444444,pas-un-id"
    found = admin.get("/api/players/by-discord", params={"ids": ids}).json()
    assert [(entry["discord_id"], entry["player"]["handle"]) for entry in found] == [
        ("111111111111111111", "Aton")
    ]
    # Rien de plus que ce qui est demandé, et aucun identifiant exposé dans la fiche.
    assert "discord_id" not in found[0]["player"]
    assert admin.get("/api/players/by-discord", params={"ids": "x,,"}).json() == []


def test_joueurs_sans_equipe(admin: TestClient) -> None:
    """
    La section publique « sans équipe » ne montre que le staff global explicitement
    coché (décision développeur du 2026-09-27) : un joueur communauté sans équipe
    (is_global_staff=False, par défaut) n'y figure pas, même sans être masqué.
    """
    team = create_team(admin)
    create_player(admin, handle="Titulaire", team_ids=[team["id"]])
    create_player(admin, handle="Coach", position="coach", is_global_staff=True)
    create_player(admin, handle="Communaute", position="other")

    everyone = admin.get("/api/players").json()
    alone = admin.get("/api/players", params={"without_team": True}).json()

    # La fiche communauté (sans équipe, sans compte Riot) n'a rien à montrer : hors liste publique.
    assert len(everyone) == 2
    assert [player["handle"] for player in alone] == ["Coach"]
    assert alone[0]["team_name"] is None


def test_mon_joueur_retrouve_par_discord_id(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """`/api/players/me` - l'onglet Compte du site (décision développeur du 2026-09-27)."""
    assert client.get("/api/players/me").json() is None  # visiteur non connecté

    sign_in(client, monkeypatch, ADMIN_ID, "Aton")  # pour créer la fiche
    create_player(client, handle="R-One", discord_id=MEMBER_ID)
    client.post("/api/auth/logout")

    sign_in(client, monkeypatch, MEMBER_ID, "R-One (Discord)")
    mine = client.get("/api/players/me").json()
    assert mine is not None and mine["handle"] == "R-One"

    client.post("/api/auth/logout")
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")  # son inscription lui a créé une fiche
    assert client.get("/api/players/me").json()["handle"] == "Aton"


def test_joueur_non_certifie_par_defaut_puis_certifie_par_l_admin(admin: TestClient) -> None:
    """`is_approved` : faux par défaut, coché à la main, exposé publiquement."""
    team = create_team(admin)
    player = create_player(admin, handle="R-One", team_ids=[team["id"]])
    assert player["is_approved"] is False

    updated = admin.put(
        f"/api/admin/players/{player['id']}",
        json={"handle": "R-One", "is_approved": True, "team_ids": [team["id"]]},
    )
    assert updated.status_code == 200
    assert updated.json()["is_approved"] is True
    assert admin.get("/api/players").json()[0]["is_approved"] is True


def test_joueur_modifie_son_recit_sans_toucher_au_reste(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """`PUT /api/players/me/story` : récit seul, jamais équipe ni certification."""
    assert client.put("/api/players/me/story", json={}).status_code == 401

    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    create_player(client, handle="R-One", discord_id=MEMBER_ID, position="mid")
    client.post("/api/auth/logout")

    sign_in(client, monkeypatch, MEMBER_ID, "R-One (Discord)")
    response = client.put(
        "/api/players/me/story",
        json={
            "description": "  Jungler depuis 2019.  ",
            "quote": "  Focus  ",
            "signature_champions": ["lee sin", "Lee Sin", "Viego"],
            "socials": {"twitch": "https://www.twitch.tv/rone"},
            "is_approved": True,  # ignoré : pas un champ du récit
            "position": "top",  # idem
        },
    )
    assert response.status_code == 200, response.text
    mine = response.json()
    assert mine["description"] == "Jungler depuis 2019."  # la bio est modifiable par le joueur
    assert mine["quote"] == "Focus"
    assert [c["label"] for c in mine["signature_champions"]] == ["lee sin", "Viego"]
    assert mine["socials"] == {"twitch": "https://www.twitch.tv/rone"}
    assert mine["is_approved"] is False
    assert mine["position"] == "mid"

    invalid = client.put("/api/players/me/story", json={"socials": {"x": "pas-une-url"}})
    assert invalid.status_code == 422


def test_joueur_declare_son_role_de_jeu(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """`PUT /api/players/me/position` : rôle de jeu seul, hors postes de staff."""
    assert client.put("/api/players/me/position", json={"position": "top"}).status_code == 401

    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    create_player(client, handle="R-One", discord_id=MEMBER_ID, position="other")
    create_player(client, handle="Coach", discord_id=OTHER_ID, position="coach")
    client.post("/api/auth/logout")

    sign_in(client, monkeypatch, MEMBER_ID, "R-One (Discord)")
    response = client.put("/api/players/me/position", json={"position": "jungle"})
    assert response.status_code == 200, response.text
    assert response.json()["position"] == "jungle"
    assert client.put("/api/players/me/position", json={"position": "coach"}).status_code == 422
    client.post("/api/auth/logout")

    sign_in(client, monkeypatch, OTHER_ID, "Coach (Discord)")  # poste de staff : admin seulement
    assert client.put("/api/players/me/position", json={"position": "top"}).status_code == 403


def test_joueur_regle_son_profil(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    """`PUT /api/players/me/profile` : pseudo, pays, date d'arrivée - rien d'autre."""
    body = {"handle": "R-One", "country": "CH", "joined_on": "2025-03-01"}
    assert client.put("/api/players/me/profile", json=body).status_code == 401

    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    create_player(client, handle="Ancien", discord_id=MEMBER_ID, is_approved=True)
    client.post("/api/auth/logout")

    sign_in(client, monkeypatch, MEMBER_ID, "R-One (Discord)")
    response = client.put("/api/players/me/profile", json=body)
    assert response.status_code == 200, response.text
    mine = response.json()
    assert (mine["handle"], mine["country"], mine["joined_on"]) == ("R-One", "ch", "2025-03-01")
    assert mine["is_approved"] is True  # la certification n'a pas bougé
    assert client.put("/api/players/me/profile", json={**body, "country": "fra"}).status_code == 422
    assert client.put("/api/players/me/profile", json={**body, "handle": " "}).status_code == 422
    future = {**body, "joined_on": "2999-01-01"}
    assert client.put("/api/players/me/profile", json=future).status_code == 422


def test_photo_du_joueur_repli_sur_discord(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Photo saisie > avatar Discord du compte connecté ; le formulaire admin garde la saisie."""
    sign_in(client, monkeypatch, ADMIN_ID, "Aton", avatar_url="https://cdn.example/avatar.png")
    mine = client.get("/api/players/me").json()  # fiche créée à l'inscription
    assert mine["avatar_url"] == "https://cdn.example/avatar.png"
    admin_view = client.get(f"/api/admin/players/{mine['id']}").json()
    assert admin_view["custom_avatar_url"] is None
    assert admin_view["avatar_url"] == "https://cdn.example/avatar.png"


def test_fiche_d_equipe_par_adresse(admin: TestClient) -> None:
    team = create_team(admin, name="Le Cercle Académie")
    create_player(admin, team_ids=[team["id"]])
    fetched = admin.get(f"/api/teams/{team['slug']}").json()
    assert fetched["name"] == "Le Cercle Académie"
    assert [player["handle"] for player in fetched["players"]] == ["R-One"]


def test_equipe_inconnue(client: TestClient) -> None:
    assert client.get("/api/teams/inconnue").status_code == 404


# --- Chronologie ------------------------------------------------------------


def milestone(**overrides: Any) -> dict[str, Any]:
    return {"happened_on": "2026-02-01", "title": "Création de l’équipe", **overrides}


def test_chronologie_enregistree_avec_l_equipe(admin: TestClient) -> None:
    team = create_team(
        admin,
        milestones=[
            milestone(kind="founding"),
            milestone(
                kind="result",
                happened_on="2026-06-14",
                title="Vainqueur de la Coupe",
                competition="Coupe de France",
                place=1,
            ),
        ],
    )

    fetched = admin.get(f"/api/teams/{team['slug']}").json()

    # Du plus récent au plus ancien : la frise se lit de haut en bas.
    assert [entry["title"] for entry in fetched["milestones"]] == [
        "Vainqueur de la Coupe",
        "Création de l’équipe",
    ]
    assert fetched["milestones"][0]["place"] == 1


def test_chronologie_remplacee_a_la_modification(admin: TestClient) -> None:
    team = create_team(admin, milestones=[milestone(title="Premier jalon")])

    updated = admin.put(
        f"/api/admin/teams/{team['id']}",
        json={"name": team["name"], "milestones": [milestone(title="Nouveau jalon")]},
    )

    assert updated.status_code == 200
    assert [entry["title"] for entry in updated.json()["milestones"]] == ["Nouveau jalon"]


def test_jalon_masque_absent_du_site(admin: TestClient) -> None:
    team = create_team(admin, milestones=[milestone(is_visible=False)])
    assert admin.get(f"/api/teams/{team['slug']}").json()["milestones"] == []
    assert len(admin.get("/api/admin/teams").json()[0]["milestones"]) == 1


def test_jalon_a_l_envers_refuse(admin: TestClient) -> None:
    response = admin.post(
        "/api/admin/teams",
        json={"name": "Le Cercle", "milestones": [milestone(place=8, place_to=5)]},
    )
    assert response.status_code == 422


def test_suppression_d_une_equipe_emporte_sa_chronologie(admin: TestClient, db_conn: Any) -> None:
    team = create_team(admin, milestones=[milestone()])
    assert admin.delete(f"/api/admin/teams/{team['id']}").status_code == 204
    assert db_conn.execute("SELECT count(*) AS n FROM team_milestones").fetchone()["n"] == 0


# --- Récit d'un joueur ------------------------------------------------------


def test_recit_du_joueur_affiche_avec_les_vignettes_de_champions(admin: TestClient) -> None:
    team = create_team(admin)
    create_player(
        admin,
        team_ids=[team["id"]],
        quote="On gagne en cercle.",
        signature_champions=["Lee Sin", "lee sin", "Viego"],
        highlight="Première finale, 2026.",
        arrival="Arrivé par le formulaire de recrutement.",
    )

    [listed] = admin.get("/api/teams").json()
    [player] = listed["players"]

    # Doublon retiré, libellés conservés, vignette fabriquée depuis Data Dragon.
    assert [champion["label"] for champion in player["signature_champions"]] == [
        "Lee Sin",
        "Viego",
    ]
    assert player["signature_champions"][0]["icon_url"].endswith(".png")
    assert player["quote"] == "On gagne en cercle."


def test_fiche_joueur_sans_recit(admin: TestClient) -> None:
    """Tout le récit est facultatif : les champs restent vides, la fiche reste servie."""
    team = create_team(admin)
    create_player(admin, team_ids=[team["id"]])

    [player] = admin.get(f"/api/teams/{team['slug']}").json()["players"]

    assert (player["quote"], player["highlight"], player["arrival"]) == (None, None, None)
    assert player["signature_champions"] == []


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


def test_suppression_d_un_joueur_emporte_ses_comptes(admin: TestClient) -> None:
    """Sans quoi le PUUID resterait pris et le même Riot ID ne pourrait pas revenir."""
    player = create_player(admin)
    admin.post(
        "/api/admin/riot/accounts",
        json={"riot_id": "R-One#EUW", "player_id": player["id"], "is_main": True},
    )

    assert admin.delete(f"/api/admin/players/{player['id']}").status_code == 204

    assert admin.get("/api/admin/riot/accounts").json() == []
    # Et la fiche peut être recréée avec le même compte.
    again = create_player(admin)
    recreated = admin.post(
        "/api/admin/riot/accounts",
        json={"riot_id": "R-One#EUW", "player_id": again["id"], "is_main": True},
    )
    assert recreated.status_code == 201, recreated.text


def test_suppression_d_un_joueur_epargne_les_comptes_de_la_communaute(admin: TestClient) -> None:
    player = create_player(admin)
    admin.post("/api/admin/riot/accounts", json={"riot_id": "Membre#EUW"})  # sans joueur

    assert admin.delete(f"/api/admin/players/{player['id']}").status_code == 204

    assert [row["riot_id"] for row in admin.get("/api/admin/riot/accounts").json()] == [
        "Membre#EUW"
    ]


def test_suppression_d_une_equipe_conserve_ses_joueurs(admin: TestClient) -> None:
    team = create_team(admin)
    player = create_player(admin, team_ids=[team["id"]])

    assert admin.delete(f"/api/admin/teams/{team['id']}").status_code == 204

    [remaining] = admin.get("/api/admin/players").json()
    assert remaining["id"] == player["id"] and remaining["teams"] == []


def test_une_personne_peut_etre_dans_plusieurs_equipes(admin: TestClient) -> None:
    alpha = create_team(admin, name="Alpha")
    beta = create_team(admin, name="Beta")
    manager = create_player(
        admin, handle="Manager", position="manager", team_ids=[beta["id"], alpha["id"]]
    )
    create_player(admin, handle="Titulaire", position="top", team_ids=[alpha["id"]])

    # Elle figure dans l'effectif de chacune de ses équipes, sans doublon dans la liste globale.
    pages = {t["slug"]: [p["handle"] for p in t["players"]] for t in admin.get("/api/teams").json()}
    assert pages == {"alpha": ["Titulaire", "Manager"], "beta": ["Manager"]}
    assert [p["handle"] for p in admin.get(f"/api/teams/{beta['slug']}").json()["players"]] == [
        "Manager"
    ]
    assert len(admin.get("/api/players").json()) == 2

    # La première équipe saisie est la principale ; le nom regroupe les deux.
    assert [t["id"] for t in manager["teams"]] == [beta["id"], alpha["id"]]
    assert manager["team_name"] == "Beta, Alpha"
    assert sorted(t["player_count"] for t in admin.get("/api/admin/teams").json()) == [1, 2]

    # Retirer une équipe garde l'autre ; doublons et équipes inconnues sont ignorés.
    body = {"handle": "Manager", "team_ids": [alpha["id"], alpha["id"], str(uuid4())]}
    updated = admin.put(f"/api/admin/players/{manager['id']}", json=body).json()
    assert [t["id"] for t in updated["teams"]] == [alpha["id"]]
    assert admin.get(f"/api/teams/{beta['slug']}").json()["players"] == []

    # Sans aucune équipe : retiré des effectifs, absent de la section « sans équipe » s'il
    # n'est pas coché staff global.
    admin.put(f"/api/admin/players/{manager['id']}", json={"handle": "Manager"})
    assert admin.get("/api/players", params={"without_team": True}).json() == []


def test_podium_compte_chaque_equipe_du_joueur(admin: TestClient, db_conn: Any) -> None:
    alpha = create_team(admin, name="Alpha")
    beta = create_team(admin, name="Beta")
    player = create_player(admin, team_ids=[alpha["id"], beta["id"]], position="mid")
    admin.post(
        "/api/admin/riot/accounts",
        json={"riot_id": "R-One#EUW", "player_id": player["id"], "is_main": True},
    )
    db_conn.execute("UPDATE riot_accounts SET tier = 'MASTER', league_points = 120")

    standings = {t["slug"]: t["ranked_player_count"] for t in admin.get("/api/ladder/teams").json()}
    assert standings == {"alpha": 1, "beta": 1}
    [row] = admin.get("/api/ladder").json()
    # Le badge ne montre que l'équipe principale, le filtre les connaît toutes.
    assert row["player"]["team_id"] == alpha["id"]
    assert [t["id"] for t in row["player"]["teams"]] == [alpha["id"], beta["id"]]


def test_podium_ne_compte_que_les_titulaires_aux_cinq_postes(
    admin: TestClient, db_conn: Any
) -> None:
    team = create_team(admin, name="Alpha")
    membres = {
        "Titulaire": {"position": "top"},
        "Doublure": {"position": "top", "is_substitute": True},
        "Polyvalent": {"position": "fill"},
        "Coach": {"position": "coach"},
        "Manager": {"position": "manager"},
    }
    for handle, fields in membres.items():
        player = create_player(admin, handle=handle, team_ids=[team["id"]], **fields)
        admin.post(
            "/api/admin/riot/accounts",
            json={"riot_id": f"{handle}#EUW", "player_id": player["id"], "is_main": True},
        )
    db_conn.execute("UPDATE riot_accounts SET tier = 'MASTER', league_points = 100")

    [standing] = admin.get("/api/ladder/teams").json()
    assert (standing["ranked_player_count"], standing["total_league_points"]) == (1, 100)


def test_inscription_cree_la_fiche_du_compte_sans_doublon(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, db_conn: Any
) -> None:
    # Un nouvel inscrit a sa fiche, reliée à son Discord, discrète (aucune équipe).
    sign_in(client, monkeypatch, MEMBER_ID, "R-One")
    mine = client.get("/api/players/me").json()
    assert mine["handle"] == "R-One" and mine["teams"] == [] and mine["is_approved"] is False
    # Se reconnecter ne crée rien de plus.
    client.post("/api/auth/logout")
    sign_in(client, monkeypatch, MEMBER_ID, "R-One")
    assert db_conn.execute("SELECT count(*) AS n FROM players").fetchone()["n"] == 1
    # Sans équipe ni compte Riot, elle n'est pas dans la liste publique.
    assert client.get("/api/players").json() == []


def test_inscription_retrouve_la_fiche_prefaite_par_l_administration(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, db_conn: Any
) -> None:
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    team = create_team(client)
    create_player(
        client, handle="Preparee", discord_id=MEMBER_ID, position="support", team_ids=[team["id"]]
    )
    client.post("/api/auth/logout")

    sign_in(client, monkeypatch, MEMBER_ID, "Pseudo Discord")
    mine = client.get("/api/players/me").json()
    assert (mine["handle"], mine["position"]) == ("Preparee", "support")
    assert [t["id"] for t in mine["teams"]] == [team["id"]]
    assert db_conn.execute(
        "SELECT count(*) AS n FROM players WHERE discord_id = %s", (MEMBER_ID,)
    ).fetchone() == {"n": 1}


def test_un_pseudo_discord_trop_long_ne_bloque_pas_l_inscription(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    sign_in(client, monkeypatch, MEMBER_ID, "x" * 64)
    assert client.get("/api/players/me").json()["handle"] == "x" * 60


def test_deux_fiches_pour_le_meme_discord_refusees(admin: TestClient) -> None:
    first = create_player(admin, handle="Une", discord_id=MEMBER_ID)
    other = create_player(admin, handle="Autre")
    second = admin.post("/api/admin/players", json={"handle": "Deux", "discord_id": MEMBER_ID})
    assert second.status_code == 409
    taken = admin.put(
        f"/api/admin/players/{other['id']}", json={"handle": "Autre", "discord_id": MEMBER_ID}
    )
    assert taken.status_code == 409
    # Réenregistrer sa propre fiche reste possible.
    same = admin.put(
        f"/api/admin/players/{first['id']}", json={"handle": "Une", "discord_id": MEMBER_ID}
    )
    assert same.status_code == 200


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


def test_verrouillage_de_moderation_efface_le_recit_et_met_la_fiche_en_lecture_seule(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """`is_locked` (2026-10-09) : récit effacé, certification retirée, plus rien de modifiable."""
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    player = create_player(
        client,
        handle="R-One",
        discord_id=MEMBER_ID,
        position="mid",
        is_approved=True,
        description="Bio abusive",
        description_en="Abusive bio",
        quote="Texte abusif",
        highlight="Autre texte",
        signature_champions=["Viego"],
        socials={"twitch": "https://www.twitch.tv/rone"},
    )
    assert player["is_locked"] is False
    client.post("/api/auth/logout")

    sign_in(client, monkeypatch, MEMBER_ID, "R-One (Discord)")
    assert client.get("/api/auth/me").json()["user"]["can_contribute"] is True
    assert client.get("/api/players/me").json()["is_locked"] is False
    client.post("/api/auth/logout")

    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    body = {"handle": "R-One", "discord_id": MEMBER_ID, "position": "mid", "is_approved": True}
    locked = client.put(f"/api/admin/players/{player['id']}", json={**body, "is_locked": True})
    assert locked.status_code == 200, locked.text
    result = locked.json()
    assert result["is_locked"] is True
    assert result["is_approved"] is False  # jamais certifiée tant qu'elle est verrouillée
    assert result["description"] is None  # la présentation (bio) est effacée aussi
    assert result["description_en"] is None
    assert result["quote"] == "Le Cercle modération"
    assert result["quote_en"] == "Le Cercle moderation"
    assert result["highlight"] is None
    assert result["signature_champions"] == []
    assert result["socials"] == {}
    # Le verrou ne fuit pas sur les routes publiques.
    public = client.get("/api/players/by-discord", params={"ids": MEMBER_ID}).json()
    assert "is_locked" not in public[0]["player"]
    client.post("/api/auth/logout")

    sign_in(client, monkeypatch, MEMBER_ID, "R-One (Discord)")
    assert client.get("/api/auth/me").json()["user"]["can_contribute"] is False
    mine = client.get("/api/players/me").json()
    assert mine["is_locked"] is True
    assert client.put("/api/players/me/story", json={"quote": "Retour"}).status_code == 403
    profile = {"handle": "Autre", "country": None, "joined_on": None}
    assert client.put("/api/players/me/profile", json=profile).status_code == 403
    assert client.put("/api/players/me/position", json={"position": "top"}).status_code == 403
    assert (
        client.post("/api/players/me/riot-accounts", json={"riot_id": "Mage#EUW"}).status_code
        == 403
    )
    assert client.get("/api/players/me").json()["quote"] == "Le Cercle modération"
    client.post("/api/auth/logout")

    # Un nouvel enregistrement admin d'une fiche déjà verrouillée n'écrase pas une mention
    # corrigée à la main, mais ne rend pas la certification.
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    again = client.put(
        f"/api/admin/players/{player['id']}",
        json={**body, "is_locked": True, "quote": "Mention corrigée"},
    )
    assert again.json()["quote"] == "Mention corrigée"
    assert again.json()["is_approved"] is False

    # Levé, le joueur reprend la main sur sa fiche (sans retrouver sa certification).
    lifted = client.put(f"/api/admin/players/{player['id']}", json=body | {"is_locked": False})
    assert lifted.json()["is_locked"] is False
    client.post("/api/auth/logout")
    sign_in(client, monkeypatch, MEMBER_ID, "R-One (Discord)")
    assert client.put("/api/players/me/story", json={"quote": "Retour"}).status_code == 200
