"""
Modèles Riot : lecture d'un Riot ID, calculs affichés (winrate, KDA) et
adresses d'images. Aucune base ni réseau ici.
"""

from datetime import UTC, datetime
from uuid import uuid4

import pytest

from app.db.schema import TABLES
from app.models.riot import (
    SOLO_QUEUE,
    TIERS,
    LiveGame,
    MatchOut,
    RankOut,
    RiotAccountIn,
    RiotAccountOut,
    parse_riot_id,
    winrate,
)

NOW = datetime(2026, 9, 22, 12, 0, tzinfo=UTC)


def account_row(**overrides: object) -> dict:
    """Une ligne de `riot_accounts` telle que la renvoie services/riot_accounts.py."""
    row = {
        "id": uuid4(),
        "game_name": "R-One",
        "tag_line": "EUW",
        "display_name": None,
        "platform": "euw1",
        "profile_icon_id": 4568,
        "summoner_level": 312,
        "tier": "EMERALD",
        "division": "II",
        "league_points": 64,
        "wins": 12,
        "losses": 8,
        "streak": 3,
        "recent_champions": [{"id": 64, "name": "LeeSin", "games": 4}],
        "top_champions": [{"id": 64, "points": 250000}],
        "is_in_game": False,
        "live_game_id": None,
        "live_queue_id": None,
        "live_champion_id": None,
        "live_started_at": None,
        "live_checked_at": None,
        "refreshed_at": NOW,
        "player_id": None,
        "player_handle": None,
        "player_position": None,
        "player_avatar_url": None,
        "player_is_approved": False,
        "team_id": None,
        "teams": [],
        "team_name": None,
    }
    return {**row, **overrides}


# --- Riot ID ----------------------------------------------------------------


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("R-One#EUW", ("R-One", "EUW")),
        ("  Aton#euw1 ", ("Aton", "EUW1")),
        ("Nom Avec Espaces#123", ("Nom Avec Espaces", "123")),
    ],
)
def test_riot_id_lu_et_normalise(value: str, expected: tuple[str, str]) -> None:
    assert parse_riot_id(value) == expected


@pytest.mark.parametrize(
    "value",
    [
        "R-One",
        "#EUW",
        "R-One#",
        "ab#EUW",
        "R-One#E",
        "R-One#TROPLONG",
        "R-One#€$",
        # Un nom de Riot ID ne contient jamais de « # » : deux séparateurs = invalide.
        "Le#Cercle#EUW",
    ],
)
def test_riot_id_invalide_refuse(value: str) -> None:
    with pytest.raises(ValueError, match="Riot ID"):
        parse_riot_id(value)


def test_saisie_d_un_compte_normalise_le_riot_id_et_la_plateforme() -> None:
    account = RiotAccountIn(riot_id=" R-One#euw ", platform=" EUW1 ", display_name="  ")
    assert account.riot_id == "R-One#EUW"
    assert (account.game_name, account.tag_line) == ("R-One", "EUW")
    assert account.platform == "euw1"
    assert account.display_name is None  # texte vide = pas de nom affiché


def test_plateforme_absente_laissee_au_serveur() -> None:
    assert RiotAccountIn(riot_id="R-One#EUW").platform is None


# --- Calculs ----------------------------------------------------------------


def test_winrate() -> None:
    assert winrate(12, 8) == 60.0
    assert winrate(1, 2) == 33.3
    assert winrate(0, 0) is None


def test_ligne_de_classement() -> None:
    account = RiotAccountOut.from_row(account_row())
    assert account.riot_id == "R-One#EUW"
    assert account.display_name == "R-One"  # à défaut, le nom du Riot ID
    assert (account.games, account.win_rate) == (20, 60.0)
    assert account.profile_icon_url is not None and "4568.png" in account.profile_icon_url
    assert account.emblem_url is not None and "emerald" in account.emblem_url
    assert account.recent_champions[0].icon_url is not None
    assert account.live is None


def test_compte_non_classe_n_a_pas_d_emblème() -> None:
    account = RiotAccountOut.from_row(account_row(tier="UNRANKED", division=None, wins=0, losses=0))
    assert account.emblem_url is None
    assert account.win_rate is None


def test_partie_en_cours() -> None:
    live = LiveGame.from_row(
        account_row(
            is_in_game=True,
            live_game_id="7123456789",
            live_queue_id=420,
            live_champion_id=64,
            live_started_at=NOW,
        )
    )
    assert live is not None
    assert (live.game_id, live.queue_key) == ("7123456789", "soloq")


def test_partie_en_cours_absente_si_le_compte_n_est_pas_en_jeu() -> None:
    assert LiveGame.from_row(account_row(is_in_game=False, live_game_id="7123456789")) is None


def match_row(**overrides: object) -> dict:
    row = {
        "match_id": "EUW1_7123456789",
        "queue_id": 420,
        "started_at": NOW,
        "duration_seconds": 1800,
        "is_remake": False,
        "champion_id": 64,
        "champion_name": "LeeSin",
        "team_position": "JUNGLE",
        "kills": 7,
        "deaths": 2,
        "assists": 9,
        "cs": 180,
        "gold_earned": 12000,
        "damage_to_champions": 21000,
        "vision_score": 30,
        "win": True,
    }
    return {**row, **overrides}


def test_partie_de_l_historique() -> None:
    match = MatchOut.from_row(match_row())
    assert match.queue_key == "soloq"
    assert match.kda == 8.0
    assert match.champion_icon_url is not None and "LeeSin.png" in match.champion_icon_url


def test_kda_sans_mort_n_est_pas_calculable() -> None:
    assert MatchOut.from_row(match_row(deaths=0)).kda is None


def test_file_inconnue_reste_affichable() -> None:
    assert MatchOut.from_row(match_row(queue_id=1700)).queue_key is None


def test_rang_d_une_file() -> None:
    rank = RankOut.from_row(
        {
            "queue": SOLO_QUEUE,
            "tier": "DIAMOND",
            "division": "IV",
            "league_points": 12,
            "wins": 30,
            "losses": 20,
            "is_hot_streak": True,
            "is_inactive": False,
            "updated_at": NOW,
        }
    )
    assert (rank.queue_key, rank.games, rank.win_rate) == ("soloq", 50, 60.0)


# --- Cohérence avec la base -------------------------------------------------


def test_palier_par_defaut_identique_en_base_et_dans_le_modele() -> None:
    for table, column in (("riot_accounts", "tier"), ("riot_ranks", "tier")):
        assert f"DEFAULT '{TIERS[0]}'" in dict(TABLES[table])[column]
