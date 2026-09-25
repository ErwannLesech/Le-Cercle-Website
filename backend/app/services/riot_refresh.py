"""
La fonction de rafraîchissement unique du projet (CLAUDE.md, contrainte n°1).

Elle interroge Riot (`riot_api.py`) puis enregistre le résultat en base
(`riot_accounts.py`). Rien d'autre n'écrit les données Riot : le bouton du site,
la tâche périodique et le script en ligne de commande passent tous par ici, via
la file d'attente de `riot_queue.py`.

Ce qu'on rafraîchit se choisit par « périmètre » (`SCOPES`), parce que les
usages n'ont pas le même coût :

    ranks    1 appel   rangs SoloQ/Flex — le moins cher, pour un classement complet
    ladder   3 à 13    rangs + partie en cours + 10 dernières parties (bouton du site)
    live     1 appel   partie en cours seulement (« est-il en jeu maintenant ? »)
    profile  4 à 14    identité (pseudo, icône, niveau) + rangs + parties (fiches joueurs)
    full     tout, identité comprise, même récente

Garde-fous (DAT §3.3) :
- un verrou en mémoire empêche deux rafraîchissements simultanés dans le processus ;
- un même compte n'est pas rafraîchi deux fois en moins de
  `RIOT_ACCOUNT_MIN_REFRESH_SECONDS`, sauf demande explicite (`force`) ;
- l'attente imposée par le limiteur est dans `riot_api`, donc inévitable.

Une erreur Riot sur un compte n'interrompt pas les autres : elle est enregistrée
dans `riot_accounts.refresh_error` et la synchronisation continue. Seule une clé
refusée arrête tout : tous les appels suivants échoueraient de la même façon.
"""

import logging
import threading
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, replace
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

import psycopg

from app.core.config import settings
from app.models.riot import SOLO_QUEUE, SOLO_QUEUE_ID, TIERS, RiotAccountIn, riot_id
from app.services import riot_accounts, riot_api, riot_assets

logger = logging.getLogger("uvicorn.error")

# Une partie plus courte est un « remake » : elle ne compte ni en victoire ni en défaite.
REMAKE_UNDER_SECONDS = 300
# Nombre de champions gardés dans `recent_champions` (DAT §4.1.4 : les 5 derniers).
RECENT_CHAMPIONS = 5
# Champions les plus maîtrisés gardés dans `top_champions` (champions signature d'une fiche joueur).
TOP_CHAMPIONS = 3


@dataclass(frozen=True)
class Scope:
    """Ce qu'un rafraîchissement va chercher. `queue_id` filtre l'historique (None = toutes)."""

    identity: bool = False
    ranks: bool = False
    live: bool = False
    matches: bool = False
    match_count: int = 10
    queue_id: int | None = SOLO_QUEUE_ID


SCOPES: dict[str, Scope] = {
    "ranks": Scope(ranks=True),
    "live": Scope(live=True),
    "ladder": Scope(identity=True, ranks=True, live=True, matches=True),
    "profile": Scope(identity=True, ranks=True, matches=True, queue_id=None),
    "full": Scope(identity=True, ranks=True, live=True, matches=True, queue_id=None),
}
DEFAULT_SCOPE = "ladder"


def scope_of(name: str) -> Scope:
    """Périmètre par son nom ; `KeyError` si le nom est inconnu (API et CLI le valident)."""
    scope = SCOPES[name]
    return replace(scope, match_count=settings.riot_match_history_count)


@dataclass
class RefreshResult:
    account_id: UUID
    riot_id: str
    # ok = données mises à jour ; skipped = rafraîchi trop récemment ; error = Riot a refusé.
    status: str
    error: str | None = None


# Verrou du processus : deux rafraîchissements en parallèle doubleraient le débit
# réel vers Riot, que le limiteur ne verrait pas venir.
_lock = threading.Lock()


def _is_fresh(moment: datetime | None, max_age_seconds: int) -> bool:
    return moment is not None and datetime.now(UTC) - moment < timedelta(seconds=max_age_seconds)


def _ms_to_datetime(value: Any) -> datetime | None:
    try:
        milliseconds = int(value)
    except (TypeError, ValueError):
        return None
    return datetime.fromtimestamp(milliseconds / 1000, UTC) if milliseconds > 0 else None


# --- Ajout d'un compte ------------------------------------------------------


def add_account(conn: psycopg.Connection, data: RiotAccountIn) -> dict[str, Any]:
    """
    Résout le Riot ID auprès de Riot, puis enregistre le compte.

    C'est le seul appel Riot fait pendant une requête HTTP : il est unique,
    l'administrateur attend une réponse, et le compte n'existe pas sans lui.
    Le rafraîchissement des données (rangs, parties) suit, en arrière-plan.
    """
    platform = riot_api.platform_of(data.platform)
    account = riot_api.find_account(data.game_name, data.tag_line, platform=platform)
    return riot_accounts.create(
        conn,
        data,
        puuid=str(account["puuid"]),
        game_name=str(account.get("gameName") or data.game_name),
        tag_line=str(account.get("tagLine") or data.tag_line),
        platform=platform,
    )


# --- Rafraîchissement d'un compte -------------------------------------------


def _refresh_identity(conn: psycopg.Connection, account: dict[str, Any]) -> None:
    """Riot ID (il change quand le joueur se renomme), icône de profil et niveau."""
    puuid, platform = account["puuid"], account["platform"]
    identity = riot_api.account_by_puuid(puuid, platform=platform)
    summoner = riot_api.summoner(puuid, platform=platform)
    game_name = str(identity.get("gameName") or account["game_name"])
    tag_line = str(identity.get("tagLine") or account["tag_line"])
    if (game_name, tag_line) != (account["game_name"], account["tag_line"]):
        logger.info(
            "Riot : %s renommé en %s",
            riot_id(account["game_name"], account["tag_line"]),
            riot_id(game_name, tag_line),
        )
    riot_accounts.save_identity(
        conn,
        account["id"],
        game_name=game_name[:16],
        tag_line=tag_line[:5],
        profile_icon_id=summoner.get("profileIconId"),
        summoner_level=summoner.get("summonerLevel"),
    )
    masteries = riot_api.top_masteries(puuid, count=TOP_CHAMPIONS, platform=platform)
    riot_accounts.save_top_champions(
        conn,
        account["id"],
        [
            {"id": int(m["championId"]), "points": int(m.get("championPoints") or 0)}
            for m in masteries
            if m.get("championId")
        ],
    )


def _rank_entry(entry: dict[str, Any]) -> dict[str, Any] | None:
    """Une entrée league-v4 → une ligne `riot_ranks`. None si la file est inexploitable."""
    queue = entry.get("queueType")
    tier = str(entry.get("tier") or "UNRANKED").upper()
    if not queue or tier not in TIERS:
        return None
    return {
        "queue": str(queue)[:24],
        "tier": tier,
        "division": (str(entry["rank"])[:3] if entry.get("rank") else None),
        "league_points": int(entry.get("leaguePoints") or 0),
        "wins": int(entry.get("wins") or 0),
        "losses": int(entry.get("losses") or 0),
        "is_hot_streak": bool(entry.get("hotStreak")),
        "is_inactive": bool(entry.get("inactive")),
    }


def _refresh_ranks(conn: psycopg.Connection, account: dict[str, Any]) -> None:
    """Rangs de toutes les files classées, puis recopie de la SoloQ sur le compte."""
    entries = riot_api.league_entries(account["puuid"], platform=account["platform"])
    ranks = [rank for rank in map(_rank_entry, entries) if rank is not None]
    riot_accounts.save_ranks(conn, account["id"], ranks)
    solo = next((rank for rank in ranks if rank["queue"] == SOLO_QUEUE), None)
    riot_accounts.save_solo_cache(
        conn,
        account["id"],
        tier=solo["tier"] if solo else "UNRANKED",
        division=solo["division"] if solo else None,
        league_points=solo["league_points"] if solo else 0,
        wins=solo["wins"] if solo else 0,
        losses=solo["losses"] if solo else 0,
    )


def _parse_live_participant(
    participant: dict[str, Any], accounts_by_puuid: dict[str, UUID]
) -> dict[str, Any]:
    """
    Un participant d'une partie en cours → une entrée de `riot_live_games.participants`.

    RGPD (cohérent avec `riot_match_players`) : le PUUID n'est jamais conservé, et
    aucune identité (Riot ID) n'est gardée pour un participant qui n'est pas un de
    nos comptes — seulement son champion, son équipe et ses sorts.
    """
    champion_id = participant.get("championId")
    account_id = accounts_by_puuid.get(participant.get("puuid") or "")
    perk_ids = ((participant.get("perks") or {}).get("perkIds")) or []
    return {
        "team_id": participant.get("teamId"),
        "champion_id": champion_id,
        "champion_name": riot_assets.champion_name(champion_id),
        "spell1_id": participant.get("spell1Id"),
        "spell2_id": participant.get("spell2Id"),
        # Premier perk renvoyé par Riot = la rune clé (keystone) de la page choisie.
        "keystone_id": perk_ids[0] if perk_ids else None,
        "is_ours": account_id is not None,
        "account_id": str(account_id) if account_id else None,
    }


def _parse_live_bans(game: dict[str, Any]) -> list[dict[str, Any]]:
    """Bans des deux équipes ; -1 (ou absent) = tour de ban non utilisé, pas un champion."""
    return [
        {
            "team_id": ban.get("teamId"),
            "champion_id": ban.get("championId"),
            "champion_name": riot_assets.champion_name(ban.get("championId")),
        }
        for ban in game.get("bannedChampions") or []
        if ban.get("championId") and ban.get("championId") != -1
    ]


def _refresh_live(
    conn: psycopg.Connection,
    account: dict[str, Any],
    accounts_by_puuid: dict[str, UUID],
    *,
    live_cache: dict[str, dict[str, Any] | None] | None = None,
) -> None:
    """
    Partie en cours : l'absence de partie est une information, elle est enregistrée aussi.

    `live_cache` (facultatif, partagé par tout un passage du suivi live) évite un
    appel Spectator par compte : dès qu'une partie est trouvée, tous nos comptes qui
    y participent sont marqués résolus, sans appel Riot supplémentaire pour eux.
    """
    puuid = account["puuid"]
    if live_cache is not None and puuid in live_cache:
        game = live_cache[puuid]
    else:
        game = riot_api.active_game(puuid, platform=account["platform"])
        if live_cache is not None:
            live_cache[puuid] = game
            if game is not None:
                for participant in game.get("participants", []):
                    other = participant.get("puuid")
                    if other and other not in live_cache:
                        live_cache[other] = game
    if game is None:
        riot_accounts.save_live(conn, account["id"], None)
        return
    participant = next((p for p in game.get("participants", []) if p.get("puuid") == puuid), {})
    game_id = str(game.get("gameId"))[:32]
    riot_accounts.save_live(
        conn,
        account["id"],
        {
            "game_id": game_id,
            "queue_id": game.get("gameQueueConfigId"),
            "champion_id": participant.get("championId"),
            "started_at": _ms_to_datetime(game.get("gameStartTime")),
        },
    )
    riot_accounts.save_live_game(
        conn,
        game_id=game_id,
        platform=account["platform"],
        queue_id=game.get("gameQueueConfigId"),
        started_at=_ms_to_datetime(game.get("gameStartTime")),
        bans=_parse_live_bans(game),
        participants=[
            _parse_live_participant(p, accounts_by_puuid) for p in game.get("participants", [])
        ],
    )


def _parse_match(data: dict[str, Any], platform: str) -> dict[str, Any] | None:
    info = data.get("info") or {}
    match_id = (data.get("metadata") or {}).get("matchId")
    started_at = _ms_to_datetime(info.get("gameStartTimestamp") or info.get("gameCreation"))
    if not match_id or started_at is None:
        return None
    duration = int(info.get("gameDuration") or 0)
    # Riot renvoie des millisecondes pour les parties sans `gameEndTimestamp`.
    if not info.get("gameEndTimestamp") and duration > 10_000:
        duration //= 1000
    early_surrender = any(
        participant.get("gameEndedInEarlySurrender")
        for participant in info.get("participants") or []
    )
    return {
        "match_id": str(match_id)[:24],
        "platform": str(info.get("platformId") or platform).lower()[:8],
        "queue_id": int(info.get("queueId") or 0),
        "game_mode": (str(info["gameMode"])[:24] if info.get("gameMode") else None),
        "game_version": (str(info["gameVersion"])[:24] if info.get("gameVersion") else None),
        "started_at": started_at,
        "duration_seconds": duration,
        "is_remake": bool(early_surrender) or duration < REMAKE_UNDER_SECONDS,
    }


def _parse_participant(participant: dict[str, Any], account_id: UUID) -> dict[str, Any]:
    name = participant.get("championName")
    return {
        "account_id": account_id,
        "champion_id": int(participant.get("championId") or 0),
        "champion_name": (str(name)[:24] if name else None),
        "team_position": str(participant.get("teamPosition") or "")[:10] or None,
        "kills": int(participant.get("kills") or 0),
        "deaths": int(participant.get("deaths") or 0),
        "assists": int(participant.get("assists") or 0),
        "cs": int(participant.get("totalMinionsKilled") or 0)
        + int(participant.get("neutralMinionsKilled") or 0),
        "gold_earned": int(participant.get("goldEarned") or 0),
        "damage_to_champions": int(participant.get("totalDamageDealtToChampions") or 0),
        "vision_score": int(participant.get("visionScore") or 0),
        "team_id": int(participant.get("teamId") or 0),
        "win": bool(participant.get("win")),
    }


def _recent_form(matches: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], int, Any]:
    """
    Champions les plus joués, série en cours et date de la dernière partie.

    La série se lit de la partie la plus récente vers la plus ancienne et
    s'arrête au premier résultat différent : positive pour des victoires,
    négative pour des défaites. Les remakes sont ignorés, comme dans le jeu.
    """
    played = [match for match in matches if not match["is_remake"]]
    counted = Counter(
        (match["champion_id"], match["champion_name"]) for match in played if match["champion_id"]
    )
    champions = [
        {"id": champion_id, "name": name, "games": games}
        for (champion_id, name), games in counted.most_common(RECENT_CHAMPIONS)
    ]
    streak = 0
    for match in played:
        if streak and match["win"] != (streak > 0):
            break
        streak += 1 if match["win"] else -1
    last_match_at = matches[0]["started_at"] if matches else None
    return champions, streak, last_match_at


def _refresh_matches(
    conn: psycopg.Connection,
    account: dict[str, Any],
    scope: Scope,
    accounts_by_puuid: dict[str, UUID],
) -> None:
    """
    Récupère les parties récentes encore inconnues, puis recalcule la forme du compte.

    Une partie déjà en base n'est jamais redemandée : au rythme d'une
    synchronisation toutes les 15 minutes, l'essentiel des appels disparaît. Une
    partie entre plusieurs de nos comptes n'est téléchargée qu'une fois, et
    enregistrée pour chacun d'eux.
    """
    match_ids = riot_api.match_ids(
        account["puuid"],
        platform=account["platform"],
        count=scope.match_count,
        queue=scope.queue_id,
    )
    known = riot_accounts.known_match_ids(conn, match_ids)
    unknown = [match_id for match_id in match_ids if match_id not in known]
    for match_id in unknown:
        data = riot_api.match(match_id, platform=account["platform"])
        match = _parse_match(data, account["platform"])
        if match is None:
            logger.warning("Riot : partie %s illisible, ignorée", match_id)
            continue
        participants = [
            _parse_participant(participant, accounts_by_puuid[participant["puuid"]])
            for participant in (data.get("info") or {}).get("participants", [])
            if participant.get("puuid") in accounts_by_puuid
        ]
        riot_accounts.save_match(conn, match, participants)
    champions, streak, last_match_at = _recent_form(
        riot_accounts.matches(
            conn, account["id"], limit=scope.match_count, queue_id=SOLO_QUEUE_ID
        )
    )
    riot_accounts.save_recent_form(
        conn, account["id"], champions=champions, streak=streak, last_match_at=last_match_at
    )


def refresh_account(
    conn: psycopg.Connection,
    account: dict[str, Any],
    scope: Scope,
    *,
    force: bool = False,
    accounts_by_puuid: dict[str, UUID] | None = None,
    live_cache: dict[str, dict[str, Any] | None] | None = None,
) -> RefreshResult:
    """
    Rafraîchit UN compte. Ne lève pas sur une erreur Riot : elle est enregistrée.

    Seule exception : une clé refusée (`RiotAuthError`) remonte, car aucun autre
    compte ne pourra aboutir tant qu'elle n'est pas renouvelée.
    """
    label = riot_id(account["game_name"], account["tag_line"])
    if not force and _is_fresh(account["refreshed_at"], settings.riot_account_min_refresh_seconds):
        return RefreshResult(account["id"], label, "skipped")

    by_puuid = accounts_by_puuid or {account["puuid"]: account["id"]}
    try:
        identity_fresh = _is_fresh(
            account["identity_refreshed_at"], settings.riot_identity_max_age_seconds
        )
        if scope.identity and (force or not identity_fresh):
            _refresh_identity(conn, account)
        if scope.ranks:
            _refresh_ranks(conn, account)
        if scope.live:
            _refresh_live(conn, account, by_puuid, live_cache=live_cache)
        if scope.matches:
            _refresh_matches(conn, account, scope, by_puuid)
    except riot_api.RiotAuthError:
        conn.rollback()
        raise
    except riot_api.RiotError as error:
        logger.warning("Riot : %s non rafraîchi (%s)", label, error)
        riot_accounts.save_result(conn, account["id"], str(error))
        return RefreshResult(account["id"], label, "error", str(error))
    riot_accounts.save_result(conn, account["id"], None)
    return RefreshResult(account["id"], label, "ok")


# --- Rafraîchissement d'un lot ----------------------------------------------


def _puuid_map(conn: psycopg.Connection) -> dict[str, UUID]:
    """PUUID → identifiant de compte, pour reconnaître nos joueurs dans une partie."""
    rows = conn.execute("SELECT id, puuid FROM riot_accounts").fetchall()
    return {row["puuid"]: row["id"] for row in rows}


def refresh_accounts(
    conn: psycopg.Connection,
    accounts: list[dict[str, Any]],
    scope: Scope,
    *,
    force: bool = False,
    on_result: Callable[[RefreshResult], None] | None = None,
) -> list[RefreshResult]:
    """
    Rafraîchit une liste de comptes, l'un après l'autre.

    Séquentiel et verrouillé : c'est le seul rythme qui respecte le limiteur.
    `on_result` (facultatif) est appelé après chaque compte, pour l'avancement.
    """
    results: list[RefreshResult] = []
    # Partagé par tout le passage : dédoublonne les appels Spectator entre comptes
    # d'une même partie (cf. _refresh_live). Sans effet si le périmètre n'a pas `live`.
    live_cache: dict[str, dict[str, Any] | None] = {}
    with _lock:
        riot_assets.refresh()  # version des images du jeu (CDN, hors quota Riot)
        by_puuid = _puuid_map(conn)
        for account in accounts:
            try:
                result = refresh_account(
                    conn,
                    account,
                    scope,
                    force=force,
                    accounts_by_puuid=by_puuid,
                    live_cache=live_cache,
                )
            except riot_api.RiotAuthError as error:
                logger.error("Riot : clé refusée, synchronisation interrompue (%s)", error)
                results.append(RefreshResult(account["id"], "", "error", str(error)))
                break
            results.append(result)
            if on_result is not None:
                on_result(result)
        if scope.live:
            riot_accounts.purge_orphan_live_games(conn)
            conn.commit()
    return results


def refresh_all(
    conn: psycopg.Connection,
    scope: Scope,
    *,
    force: bool = False,
    visible_only: bool = True,
    on_result: Callable[[RefreshResult], None] | None = None,
) -> list[RefreshResult]:
    """Rafraîchit tous les comptes du classement (tâche périodique, script)."""
    accounts = riot_accounts.list_ladder(conn, visible_only=visible_only)
    return refresh_accounts(conn, accounts, scope, force=force, on_result=on_result)
