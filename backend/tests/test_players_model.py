"""Modèles Équipes et Joueurs : saisie, nettoyage, cohérence avec le schéma."""

from datetime import UTC, date, datetime
from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.db.schema import TABLES
from app.models.player import (
    MILESTONE_KINDS,
    PLAYER_POSITIONS,
    PLAYER_SOCIAL_NETWORKS,
    MilestoneIn,
    PlayerIn,
    PlayerOut,
    TeamIn,
    TeamOut,
)

from .test_riot_model import account_row

NOW = datetime(2026, 9, 22, 12, 0, tzinfo=UTC)


def player_row(**overrides: object) -> dict:
    row = {
        "id": uuid4(),
        "teams": [],
        "team_name": None,
        "discord_id": None,
        "handle": "R-One",
        "position": "jungle",
        "is_substitute": False,
        "avatar_url": None,
        "country": "fr",
        "description": None,
        "description_en": None,
        "quote": None,
        "quote_en": None,
        "signature_champions": [],
        "highlight": None,
        "highlight_en": None,
        "arrival": None,
        "arrival_en": None,
        "socials": {},
        "joined_on": date(2026, 1, 15),
        "sort_order": 0,
        "is_visible": True,
        "is_approved": False,
        "created_at": NOW,
    }
    return {**row, **overrides}


# --- Équipes ----------------------------------------------------------------


def test_equipe_minimale() -> None:
    team = TeamIn(name="  Le Cercle Academy  ")
    assert team.name == "Le Cercle Academy"
    assert (team.game, team.slug, team.is_visible) == ("League of Legends", None, True)
    # Devise, banniere, fondation et chronologie sont facultatives.
    assert (team.tagline, team.banner_url, team.founded_on, team.milestones) == (
        None,
        None,
        None,
        [],
    )


def test_nom_d_equipe_obligatoire() -> None:
    with pytest.raises(ValidationError, match="obligatoire"):
        TeamIn(name="   ")


def test_slug_d_equipe_controle() -> None:
    assert TeamIn(name="Le Cercle", slug="le-cercle-academy").slug == "le-cercle-academy"
    with pytest.raises(ValidationError, match="minuscules"):
        TeamIn(name="Le Cercle", slug="Le Cercle !")


# --- Joueurs ----------------------------------------------------------------


def test_fiche_joueur_minimale() -> None:
    player = PlayerIn(handle="  Aton ")
    assert player.handle == "Aton"
    assert (player.position, player.is_substitute, player.team_ids) == ("other", False, [])


def test_pseudo_obligatoire() -> None:
    with pytest.raises(ValidationError, match="obligatoire"):
        PlayerIn(handle=" ")


def test_poste_inconnu_refuse() -> None:
    with pytest.raises(ValidationError):
        PlayerIn(handle="Aton", position="botlane")


def test_pays_normalise() -> None:
    assert PlayerIn(handle="Aton", country=" FR ").country == "fr"
    assert PlayerIn(handle="Aton", country="").country is None
    with pytest.raises(ValidationError, match="2 lettres"):
        PlayerIn(handle="Aton", country="france")


def test_reseaux_ordonnes_et_vides_ignores() -> None:
    player = PlayerIn(
        handle="Aton",
        socials={
            "youtube": "https://youtube.com/@aton",
            "twitch": "https://twitch.tv/aton",
            "x": "",
        },
    )
    # L'ordre est celui de PLAYER_SOCIAL_NETWORKS, pas celui de la saisie.
    assert list(player.socials) == ["twitch", "youtube"]


def test_reseau_avec_adresse_invalide_refuse() -> None:
    with pytest.raises(ValidationError, match="twitch"):
        PlayerIn(handle="Aton", socials={"twitch": "javascript:alert(1)"})


def test_recit_du_joueur_entierement_facultatif() -> None:
    """Une fiche sans récit reste valide : l'affichage s'adapte à ce qui est rempli."""
    player = PlayerIn(handle="Aton")
    assert (player.quote, player.highlight, player.arrival) == (None, None, None)
    assert player.signature_champions == []


def test_champions_signature_nettoyes() -> None:
    player = PlayerIn(handle="Aton", signature_champions=["  Lee Sin  ", "", "lee sin", "Viego"])
    # Les vides sautent et les doublons ne comptent qu'une fois (casse ignorée).
    assert player.signature_champions == ["Lee Sin", "Viego"]


def test_trop_de_champions_signature_refuses() -> None:
    with pytest.raises(ValidationError):
        PlayerIn(handle="Aton", signature_champions=["Ahri", "Viego", "Yone", "Sett"])


# --- Chronologie ------------------------------------------------------------


def test_jalon_minimal() -> None:
    milestone = MilestoneIn(happened_on=date(2026, 2, 1), title="  Création de l'équipe  ")
    assert milestone.title == "Création de l'équipe"
    assert (milestone.kind, milestone.place, milestone.is_visible) == ("other", None, True)


def test_titre_de_jalon_obligatoire() -> None:
    with pytest.raises(ValidationError, match="obligatoire"):
        MilestoneIn(happened_on=date(2026, 2, 1), title="   ")


def test_plage_de_places_d_un_jalon() -> None:
    quarts = MilestoneIn(happened_on=date(2026, 2, 1), title="Quarts", place=5, place_to=8)
    assert (quarts.place, quarts.place_to) == (5, 8)
    cinquieme = MilestoneIn(happened_on=date(2026, 2, 1), title="5e", place=5, place_to=5)
    assert cinquieme.place_to is None  # « 5 à 5 » = la 5e place
    with pytest.raises(ValidationError, match="envers"):
        MilestoneIn(happened_on=date(2026, 2, 1), title="Quarts", place=8, place_to=5)
    with pytest.raises(ValidationError, match="plage de places"):
        MilestoneIn(happened_on=date(2026, 2, 1), title="Quarts", place_to=8)


# --- Affichage --------------------------------------------------------------


def test_joueur_affiche_avec_ses_comptes() -> None:
    player = PlayerOut.from_row(player_row(), [account_row(tier="DIAMOND", division="I")])
    assert player.handle == "R-One"
    assert player.accounts[0].tier == "DIAMOND"


def test_joueur_sans_compte_riot_reste_affichable() -> None:
    """Un membre du staff n'a pas de compte de jeu : sa fiche existe quand même."""
    assert PlayerOut.from_row(player_row(position="coach"), []).accounts == []


def test_champions_signature_recoivent_leur_vignette() -> None:
    player = PlayerOut.from_row(player_row(signature_champions=["Lee Sin"]), [])
    champion = player.signature_champions[0]
    assert champion.label == "Lee Sin"
    # Le libellé saisi est conservé tel quel ; l'adresse, elle, suit Data Dragon.
    assert champion.icon_url is not None and champion.icon_url.endswith(".png")


def team_row(**overrides: object) -> dict:
    row = {
        "id": uuid4(),
        "slug": "le-cercle",
        "name": "Le Cercle",
        "game": "League of Legends",
        "division": "LFL2",
        "tagline": None,
        "tagline_en": None,
        "logo_url": None,
        "banner_url": None,
        "description": None,
        "description_en": None,
        "color": None,
        "founded_on": None,
    }
    return {**row, **overrides}


def test_equipe_affichee_avec_son_effectif() -> None:
    row = team_row()
    players = [
        PlayerOut.from_row(
            player_row(teams=[{"id": str(row["id"]), "slug": "le-cercle", "name": "Le Cercle"}]), []
        )
    ]
    team = TeamOut.from_row(row, players)
    assert team.slug == "le-cercle"
    assert [p.handle for p in team.players] == ["R-One"]
    assert team.milestones == []


def test_equipe_affichee_avec_sa_chronologie() -> None:
    """Un jalon « result » sert à la fois la frise et le palmarès."""
    team = TeamOut.from_row(
        team_row(),
        [],
        [
            {
                "id": uuid4(),
                "kind": "result",
                "happened_on": date(2026, 6, 14),
                "title": "Vainqueur de la Coupe",
                "title_en": None,
                "detail": None,
                "detail_en": None,
                "competition": "Coupe de France",
                "place": 1,
                "place_to": None,
                "url": None,
            }
        ],
    )
    assert [milestone.place for milestone in team.milestones] == [1]


# --- Cohérence avec la base -------------------------------------------------


def test_postes_du_modele_alignes_sur_la_base() -> None:
    check = dict(TABLES["players"])["position"]
    allowed = check.split("CHECK (position IN (")[1].split("))")[0]
    assert allowed.replace("'", "").replace('"', "").replace("\n", "").split(", ") == list(
        PLAYER_POSITIONS
    )
    assert f"DEFAULT '{PLAYER_POSITIONS[-1]}'" in check  # le défaut = « other »


def test_natures_de_jalon_alignees_sur_la_base() -> None:
    check = dict(TABLES["team_milestones"])["kind"]
    allowed = check.split("CHECK (kind IN (")[1].split("))")[0]
    assert allowed.replace("'", "").replace("\n", "").split(", ") == list(MILESTONE_KINDS)
    assert f"DEFAULT '{MILESTONE_KINDS[-1]}'" in check  # le défaut = « other »


def test_twitch_fait_partie_des_reseaux_d_un_joueur() -> None:
    """Contrairement aux créateurs, dont la chaîne Twitch est une colonne à part."""
    assert "twitch" in PLAYER_SOCIAL_NETWORKS


def test_joueur_non_certifie_par_defaut() -> None:
    assert PlayerIn(handle="R-One").is_approved is False
    assert PlayerOut.from_row(player_row(), []).is_approved is False
    assert PlayerOut.from_row(player_row(is_approved=True), []).is_approved is True
