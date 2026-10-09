"""
Rafraîchissement d'un compte Riot : ce qui est réellement écrit en base.

Riot est simulé au niveau du module `riot_api` (aucun réseau) ; la base, elle,
est réelle - c'est tout l'intérêt : rangs, parties, série en cours et champions
récents se vérifient sur les vraies tables (cf. TEST_DATABASE_URL).
"""

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

import psycopg
import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.models.riot import FLEX_QUEUE, SOLO_QUEUE
from app.services import riot_accounts, riot_api, riot_assets, riot_refresh

from .conftest import requires_postgres

pytestmark = requires_postgres

NOW = datetime.now(UTC)


# --- Réponses Riot simulées -------------------------------------------------


def league_entry(queue: str = SOLO_QUEUE, **overrides: Any) -> dict[str, Any]:
    return {
        "queueType": queue,
        "tier": "EMERALD",
        "rank": "II",
        "leaguePoints": 64,
        "wins": 12,
        "losses": 8,
        "hotStreak": False,
        "inactive": False,
        **overrides,
    }


def match_payload(
    match_id: str,
    puuids: list[str],
    *,
    queue: int = 420,
    win: bool = True,
    champion: tuple[int, str] = (64, "LeeSin"),
    minutes_ago: int = 60,
    duration: int = 1800,
) -> dict[str, Any]:
    started = NOW - timedelta(minutes=minutes_ago)
    return {
        "metadata": {"matchId": match_id},
        "info": {
            "platformId": "EUW1",
            "queueId": queue,
            "gameMode": "CLASSIC",
            "gameVersion": "26.18.1",
            "gameStartTimestamp": int(started.timestamp() * 1000),
            "gameEndTimestamp": int((started + timedelta(seconds=duration)).timestamp() * 1000),
            "gameDuration": duration,
            "participants": [
                {
                    "puuid": puuid,
                    "championId": champion[0],
                    "championName": champion[1],
                    "teamPosition": "JUNGLE",
                    "kills": 7,
                    "deaths": 2,
                    "assists": 9,
                    "totalMinionsKilled": 150,
                    "neutralMinionsKilled": 30,
                    "goldEarned": 12000,
                    "totalDamageDealtToChampions": 21000,
                    "visionScore": 30,
                    "teamId": 100,
                    "win": win,
                }
                for puuid in puuids
            ],
        },
    }


def active_game(puuid: str, champion_id: int = 64) -> dict[str, Any]:
    return {
        "gameId": 7123456789,
        "gameQueueConfigId": 420,
        "gameStartTime": int((NOW - timedelta(minutes=12)).timestamp() * 1000),
        "participants": [{"puuid": puuid, "championId": champion_id}],
    }


class FakeRiot:
    """Riot simulé : réponses programmées, et compteur d'appels par route."""

    def __init__(self) -> None:
        self.calls: list[str] = []
        self.entries: dict[str, list[dict[str, Any]]] = {}
        self.games: dict[str, dict[str, Any] | None] = {}
        self.history: dict[str, list[str]] = {}
        self.matches: dict[str, dict[str, Any]] = {}
        self.identities: dict[str, dict[str, Any]] = {}
        self.fail: dict[str, Exception] = {}

    def install(self, monkeypatch: pytest.MonkeyPatch) -> "FakeRiot":
        monkeypatch.setattr(riot_api, "league_entries", self.league_entries)
        monkeypatch.setattr(riot_api, "active_game", self.active_game)
        monkeypatch.setattr(riot_api, "match_ids", self.match_ids)
        monkeypatch.setattr(riot_api, "match", self.match)
        monkeypatch.setattr(riot_api, "account_by_puuid", self.account_by_puuid)
        monkeypatch.setattr(riot_api, "summoner", self.summoner)
        monkeypatch.setattr(
            riot_api,
            "top_masteries",
            lambda puuid, **_: [{"championId": 64, "championPoints": 1000}],
        )
        # Data Dragon : pas de réseau pendant les tests.
        monkeypatch.setattr(riot_assets, "refresh", lambda **_: riot_assets.FALLBACK_VERSION)
        return self

    def _check(self, route: str, puuid: str) -> None:
        self.calls.append(route)
        error = self.fail.get(puuid)
        if error is not None:
            raise error

    def league_entries(self, puuid: str, **_: Any) -> list[dict[str, Any]]:
        self._check("league", puuid)
        return self.entries.get(puuid, [])

    def active_game(self, puuid: str, **_: Any) -> dict[str, Any] | None:
        self._check("spectator", puuid)
        return self.games.get(puuid)

    def match_ids(self, puuid: str, **_: Any) -> list[str]:
        self._check("match-ids", puuid)
        return self.history.get(puuid, [])

    def match(self, match_id: str, **_: Any) -> dict[str, Any]:
        self.calls.append("match")
        return self.matches[match_id]

    def account_by_puuid(self, puuid: str, **_: Any) -> dict[str, Any]:
        self._check("account", puuid)
        return self.identities.get(puuid, {"gameName": "R-One", "tagLine": "EUW"})

    def summoner(self, puuid: str, **_: Any) -> dict[str, Any]:
        self._check("summoner", puuid)
        return {"profileIconId": 4568, "summonerLevel": 312}


# --- Base de test -----------------------------------------------------------


@pytest.fixture
def riot(monkeypatch: pytest.MonkeyPatch) -> FakeRiot:
    monkeypatch.setattr(settings, "riot_api_key", "RGAPI-test")
    return FakeRiot().install(monkeypatch)


def add_account(
    conn: psycopg.Connection, game_name: str = "R-One", puuid: str = "puuid-1", **fields: Any
) -> UUID:
    row = conn.execute(
        """
        INSERT INTO riot_accounts (puuid, game_name, tag_line, platform)
        VALUES (%s, %s, 'EUW', 'euw1') RETURNING id
        """,
        (puuid, game_name),
    ).fetchone()
    assert row is not None
    for column, value in fields.items():
        conn.execute(f"UPDATE riot_accounts SET {column} = %s WHERE id = %s", (value, row["id"]))
    return row["id"]


def refresh(
    conn: psycopg.Connection, account_id: UUID, scope: str, *, force: bool = False
) -> riot_refresh.RefreshResult:
    account = riot_accounts.get(conn, account_id)
    assert account is not None
    return riot_refresh.refresh_accounts(
        conn, [account], riot_refresh.scope_of(scope), force=force
    )[0]


# --- Rangs ------------------------------------------------------------------


def test_les_deux_files_sont_enregistrees_et_la_soloq_recopiee(
    client: TestClient, db_conn: psycopg.Connection, riot: FakeRiot
) -> None:
    account_id = add_account(db_conn)
    riot.entries["puuid-1"] = [
        league_entry(),
        league_entry(FLEX_QUEUE, tier="GOLD", rank="I", leaguePoints=30, wins=5, losses=5),
    ]

    assert refresh(db_conn, account_id, "ranks").status == "ok"

    ranks = {rank["queue"]: rank for rank in riot_accounts.ranks(db_conn, account_id)}
    assert set(ranks) == {SOLO_QUEUE, FLEX_QUEUE}
    assert ranks[FLEX_QUEUE]["tier"] == "GOLD"
    # Le classement du site ne lit que la ligne du compte : c'est la SoloQ qui s'y recopie.
    account = riot_accounts.get(db_conn, account_id)
    assert account is not None
    assert (account["tier"], account["division"], account["league_points"]) == ("EMERALD", "II", 64)
    assert (account["wins"], account["losses"]) == (12, 8)
    assert account["refreshed_at"] is not None and account["refresh_error"] is None


def test_compte_non_classe_remis_a_zero(
    client: TestClient, db_conn: psycopg.Connection, riot: FakeRiot
) -> None:
    account_id = add_account(db_conn, tier="DIAMOND", division="I", league_points=80)
    riot.entries["puuid-1"] = []

    refresh(db_conn, account_id, "ranks")

    account = riot_accounts.get(db_conn, account_id)
    assert account is not None
    assert (account["tier"], account["division"], account["league_points"]) == ("UNRANKED", None, 0)


def test_rang_resynchronise_ecrase_la_ligne_existante(
    client: TestClient, db_conn: psycopg.Connection, riot: FakeRiot
) -> None:
    account_id = add_account(db_conn)
    riot.entries["puuid-1"] = [league_entry()]
    refresh(db_conn, account_id, "ranks")
    riot.entries["puuid-1"] = [league_entry(leaguePoints=88, wins=13)]
    refresh(db_conn, account_id, "ranks", force=True)

    ranks = riot_accounts.ranks(db_conn, account_id)
    assert len(ranks) == 1  # une seule ligne par file, pas un historique
    assert (ranks[0]["league_points"], ranks[0]["wins"]) == (88, 13)


# --- Partie en cours --------------------------------------------------------


def test_partie_en_cours_enregistree_puis_effacee(
    client: TestClient, db_conn: psycopg.Connection, riot: FakeRiot
) -> None:
    account_id = add_account(db_conn)
    riot.games["puuid-1"] = active_game("puuid-1")
    refresh(db_conn, account_id, "live")

    account = riot_accounts.get(db_conn, account_id)
    assert account is not None
    assert account["is_in_game"] and account["live_game_id"] == "7123456789"
    assert (account["live_queue_id"], account["live_champion_id"]) == (420, 64)

    riot.games["puuid-1"] = None  # partie terminée
    refresh(db_conn, account_id, "live", force=True)
    account = riot_accounts.get(db_conn, account_id)
    assert account is not None
    assert not account["is_in_game"] and account["live_game_id"] is None
    assert account["live_checked_at"] is not None  # « vérifié, il ne joue pas » est une information


# --- Historique -------------------------------------------------------------


def test_historique_enregistre_avec_serie_et_champions(
    client: TestClient, db_conn: psycopg.Connection, riot: FakeRiot
) -> None:
    account_id = add_account(db_conn)
    riot.history["puuid-1"] = ["EUW1_3", "EUW1_2", "EUW1_1"]
    riot.matches = {
        "EUW1_3": match_payload("EUW1_3", ["puuid-1"], win=True, minutes_ago=30),
        "EUW1_2": match_payload("EUW1_2", ["puuid-1"], win=True, minutes_ago=90),
        "EUW1_1": match_payload(
            "EUW1_1", ["puuid-1"], win=False, champion=(157, "Yasuo"), minutes_ago=150
        ),
    }

    refresh(db_conn, account_id, "ladder")

    matches = riot_accounts.matches(db_conn, account_id)
    assert [match["match_id"] for match in matches] == ["EUW1_3", "EUW1_2", "EUW1_1"]
    assert matches[0]["cs"] == 180  # sbires + monstres
    account = riot_accounts.get(db_conn, account_id)
    assert account is not None
    # Deux victoires d'affilée, la défaite arrête le décompte.
    assert account["streak"] == 2
    assert account["recent_champions"][0] == {"id": 64, "name": "LeeSin", "games": 2}
    assert account["last_match_at"] is not None


def test_serie_de_defaites_est_negative(
    client: TestClient, db_conn: psycopg.Connection, riot: FakeRiot
) -> None:
    account_id = add_account(db_conn)
    riot.history["puuid-1"] = ["EUW1_2", "EUW1_1"]
    riot.matches = {
        "EUW1_2": match_payload("EUW1_2", ["puuid-1"], win=False, minutes_ago=30),
        "EUW1_1": match_payload("EUW1_1", ["puuid-1"], win=False, minutes_ago=90),
    }
    refresh(db_conn, account_id, "ladder")

    account = riot_accounts.get(db_conn, account_id)
    assert account is not None and account["streak"] == -2


def test_remake_ignore_dans_la_serie(
    client: TestClient, db_conn: psycopg.Connection, riot: FakeRiot
) -> None:
    account_id = add_account(db_conn)
    riot.history["puuid-1"] = ["EUW1_2", "EUW1_1"]
    riot.matches = {
        # Partie abandonnée au bout de 3 minutes : ni victoire ni défaite.
        "EUW1_2": match_payload("EUW1_2", ["puuid-1"], win=False, duration=180, minutes_ago=10),
        "EUW1_1": match_payload("EUW1_1", ["puuid-1"], win=True, minutes_ago=90),
    }
    refresh(db_conn, account_id, "ladder")

    stored = db_conn.execute(
        "SELECT is_remake FROM riot_matches WHERE match_id = 'EUW1_2'"
    ).fetchone()
    assert stored is not None and stored["is_remake"]
    account = riot_accounts.get(db_conn, account_id)
    assert account is not None and account["streak"] == 1


def test_une_partie_deja_connue_n_est_pas_retelechargee(
    client: TestClient, db_conn: psycopg.Connection, riot: FakeRiot
) -> None:
    account_id = add_account(db_conn)
    riot.history["puuid-1"] = ["EUW1_1"]
    riot.matches = {"EUW1_1": match_payload("EUW1_1", ["puuid-1"])}
    refresh(db_conn, account_id, "ladder")
    riot.calls.clear()

    refresh(db_conn, account_id, "ladder", force=True)

    assert "match" not in riot.calls  # seul l'inventaire des identifiants est redemandé
    assert riot.calls.count("match-ids") == 1


def test_une_partie_entre_deux_de_nos_comptes_est_telechargee_une_fois(
    client: TestClient, db_conn: psycopg.Connection, riot: FakeRiot
) -> None:
    first = add_account(db_conn, "R-One", "puuid-1")
    second = add_account(db_conn, "Aton", "puuid-2")
    riot.history = {"puuid-1": ["EUW1_1"], "puuid-2": ["EUW1_1"]}
    riot.matches = {"EUW1_1": match_payload("EUW1_1", ["puuid-1", "puuid-2"])}

    accounts = riot_accounts.list_ladder(db_conn)
    riot_refresh.refresh_accounts(db_conn, accounts, riot_refresh.scope_of("ladder"))

    assert riot.calls.count("match") == 1
    assert len(riot_accounts.matches(db_conn, first)) == 1
    assert len(riot_accounts.matches(db_conn, second)) == 1


def test_les_autres_joueurs_de_la_partie_ne_sont_pas_enregistres(
    client: TestClient, db_conn: psycopg.Connection, riot: FakeRiot
) -> None:
    """RGPD : on ne conserve que les performances de nos propres comptes."""
    account_id = add_account(db_conn)
    riot.history["puuid-1"] = ["EUW1_1"]
    riot.matches = {"EUW1_1": match_payload("EUW1_1", ["puuid-1", "inconnu-1", "inconnu-2"])}

    refresh(db_conn, account_id, "ladder")

    stored = db_conn.execute("SELECT count(*) AS n FROM riot_match_players").fetchone()
    assert stored is not None and stored["n"] == 1


# --- Identité ---------------------------------------------------------------


def test_renommage_du_compte_suivi(
    client: TestClient, db_conn: psycopg.Connection, riot: FakeRiot
) -> None:
    account_id = add_account(db_conn)
    riot.identities["puuid-1"] = {"gameName": "R-One Bis", "tagLine": "CRCL"}

    refresh(db_conn, account_id, "profile")

    account = riot_accounts.get(db_conn, account_id)
    assert account is not None
    assert (account["game_name"], account["tag_line"]) == ("R-One Bis", "CRCL")
    assert (account["profile_icon_id"], account["summoner_level"]) == (4568, 312)


def test_identite_recente_n_est_pas_redemandee(
    client: TestClient, db_conn: psycopg.Connection, riot: FakeRiot
) -> None:
    account_id = add_account(db_conn, identity_refreshed_at=NOW)
    refresh(db_conn, account_id, "profile")
    assert "account" not in riot.calls and "summoner" not in riot.calls
    # « force » sert à passer outre : c'est ce que fait l'ajout d'un compte.
    refresh(db_conn, account_id, "profile", force=True)
    assert "account" in riot.calls


# --- Garde-fous -------------------------------------------------------------


def test_compte_rafraichi_recemment_est_ignore(
    client: TestClient, db_conn: psycopg.Connection, riot: FakeRiot
) -> None:
    account_id = add_account(db_conn, refreshed_at=NOW)
    assert refresh(db_conn, account_id, "ladder").status == "skipped"
    assert riot.calls == []  # aucun appel à Riot : c'est tout l'intérêt du garde-fou


def test_le_delai_minimum_se_force(
    client: TestClient, db_conn: psycopg.Connection, riot: FakeRiot
) -> None:
    account_id = add_account(db_conn, refreshed_at=NOW)
    assert refresh(db_conn, account_id, "ranks", force=True).status == "ok"
    assert riot.calls == ["league"]


def test_delai_minimum_depasse(
    client: TestClient, db_conn: psycopg.Connection, riot: FakeRiot, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "riot_account_min_refresh_seconds", 60)
    account_id = add_account(db_conn, refreshed_at=NOW - timedelta(minutes=5))
    assert refresh(db_conn, account_id, "ranks").status == "ok"


def test_une_erreur_riot_est_enregistree_sans_bloquer_les_autres(
    client: TestClient, db_conn: psycopg.Connection, riot: FakeRiot
) -> None:
    first = add_account(db_conn, "R-One", "puuid-1")
    second = add_account(db_conn, "Aton", "puuid-2")
    riot.fail["puuid-1"] = riot_api.RiotUnavailable("Riot league-v4 : HTTP 503")
    riot.entries["puuid-2"] = [league_entry()]

    results = riot_refresh.refresh_accounts(
        db_conn, riot_accounts.list_ladder(db_conn), riot_refresh.scope_of("ranks")
    )

    assert {result.riot_id: result.status for result in results} == {
        "R-One#EUW": "error",
        "Aton#EUW": "ok",
    }
    failed = riot_accounts.get(db_conn, first)
    assert failed is not None and "503" in failed["refresh_error"]
    assert failed["refreshed_at"] is None
    ok = riot_accounts.get(db_conn, second)
    assert ok is not None and ok["tier"] == "EMERALD"


def test_l_erreur_precedente_est_effacee_par_une_reussite(
    client: TestClient, db_conn: psycopg.Connection, riot: FakeRiot
) -> None:
    account_id = add_account(db_conn, refresh_error="panne précédente")
    riot.entries["puuid-1"] = [league_entry()]
    refresh(db_conn, account_id, "ranks")

    account = riot_accounts.get(db_conn, account_id)
    assert account is not None and account["refresh_error"] is None


def test_une_cle_refusee_arrete_la_synchronisation(
    client: TestClient, db_conn: psycopg.Connection, riot: FakeRiot
) -> None:
    """Inutile d'insister : tous les comptes suivants échoueraient pareil."""
    add_account(db_conn, "R-One", "puuid-1")
    add_account(db_conn, "Aton", "puuid-2")
    riot.fail["puuid-1"] = riot_api.RiotAuthError("Clé Riot refusée")
    riot.fail["puuid-2"] = riot_api.RiotAuthError("Clé Riot refusée")

    results = riot_refresh.refresh_accounts(
        db_conn, riot_accounts.list_ladder(db_conn), riot_refresh.scope_of("ranks")
    )

    assert len(results) == 1 and results[0].status == "error"
    assert riot.calls == ["league"]
