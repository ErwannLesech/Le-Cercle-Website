"""Modèles Équipes et Joueurs : saisie, nettoyage, cohérence avec le schéma."""

from datetime import UTC, date, datetime
from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.db.schema import TABLES
from app.models.player import (
    PLAYER_POSITIONS,
    PLAYER_SOCIAL_NETWORKS,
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
        "team_id": None,
        "team_name": None,
        "discord_id": None,
        "handle": "R-One",
        "position": "jungle",
        "is_substitute": False,
        "avatar_url": None,
        "country": "fr",
        "description": None,
        "description_en": None,
        "socials": {},
        "joined_on": date(2026, 1, 15),
        "sort_order": 0,
        "is_visible": True,
        "created_at": NOW,
    }
    return {**row, **overrides}


# --- Équipes ----------------------------------------------------------------


def test_equipe_minimale() -> None:
    team = TeamIn(name="  Le Cercle Academy  ")
    assert team.name == "Le Cercle Academy"
    assert (team.game, team.slug, team.is_visible) == ("League of Legends", None, True)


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
    assert (player.position, player.is_substitute, player.team_id) == ("other", False, None)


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


# --- Affichage --------------------------------------------------------------


def test_joueur_affiche_avec_ses_comptes() -> None:
    player = PlayerOut.from_row(player_row(), [account_row(tier="DIAMOND", division="I")])
    assert player.handle == "R-One"
    assert player.accounts[0].tier == "DIAMOND"


def test_joueur_sans_compte_riot_reste_affichable() -> None:
    """Un membre du staff n'a pas de compte de jeu : sa fiche existe quand même."""
    assert PlayerOut.from_row(player_row(position="coach"), []).accounts == []


def test_equipe_affichee_avec_son_effectif() -> None:
    team_id = uuid4()
    players = [PlayerOut.from_row(player_row(team_id=team_id), [])]
    team = TeamOut.from_row(
        {
            "id": team_id,
            "slug": "le-cercle",
            "name": "Le Cercle",
            "game": "League of Legends",
            "division": "LFL2",
            "logo_url": None,
            "description": None,
            "description_en": None,
        },
        players,
    )
    assert team.slug == "le-cercle"
    assert [p.handle for p in team.players] == ["R-One"]


# --- Cohérence avec la base -------------------------------------------------


def test_postes_du_modele_alignes_sur_la_base() -> None:
    check = dict(TABLES["players"])["position"]
    allowed = check.split("CHECK (position IN (")[1].split("))")[0]
    assert allowed.replace("'", "").replace('"', "").replace("\n", "").split(", ") == list(
        PLAYER_POSITIONS
    )
    assert f"DEFAULT '{PLAYER_POSITIONS[-1]}'" in check  # le défaut = « other »


def test_twitch_fait_partie_des_reseaux_d_un_joueur() -> None:
    """Contrairement aux créateurs, dont la chaîne Twitch est une colonne à part."""
    assert "twitch" in PLAYER_SOCIAL_NETWORKS
