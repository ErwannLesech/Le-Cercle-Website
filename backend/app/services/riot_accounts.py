"""
Accès base des données Riot : comptes, rangs, parties.

Tout le SQL du domaine Riot est ici ; les appels à Riot sont dans
`riot_api.py` et leur orchestration dans `riot_refresh.py`. Cette séparation
permet de lire le classement sans jamais toucher au réseau (DAT §3.3) : les
pages du site n'utilisent que ce module.

Tri du classement : palier, puis division, puis LP - l'ordre du jeu. Les listes
de référence (`TIERS`, `DIVISIONS`) viennent de `app/models/riot.py` et sont
passées en paramètres SQL, jamais concaténées dans la requête.
"""

from typing import Any
from uuid import UUID

import psycopg
from psycopg.types.json import Jsonb

from app.models.riot import APEX_TIERS, DIVISIONS, TIERS, RiotAccountIn, RiotAccountPatch
from app.services.teams import PRIMARY_TEAM_ID

# Postes qui rapportent des points au podium d'équipes (un titulaire par poste). `fill` n'y est pas :
# ce n'est pas un poste tenu en équipe officielle.
PODIUM_POSITIONS = ("top", "jungle", "mid", "adc", "support")

# Un joueur peut avoir plusieurs équipes : le badge n'en montre qu'une (la principale, cf.
# `PRIMARY_TEAM_ID`), mais `teams` les liste toutes pour que le filtre par équipe le retrouve.
SELECT_ACCOUNT = f"""
    SELECT a.id, a.discord_id, a.player_id, a.is_main, a.display_name, a.source, a.puuid,
           a.game_name, a.tag_line, a.platform, a.is_visible, a.is_verified, a.profile_icon_id,
           a.summoner_level, a.tier, a.division, a.league_points, a.wins, a.losses, a.streak,
           a.recent_champions, a.top_champions, a.is_in_game, a.live_game_id, a.live_queue_id, a.live_champion_id,
           a.live_started_at, a.live_checked_at, a.identity_refreshed_at, a.matches_refreshed_at,
           a.last_match_at, a.refreshed_at, a.refresh_error, a.created_at,
           p.handle AS player_handle, p.position AS player_position,
           COALESCE(p.avatar_url, (SELECT u.avatar_url FROM users u WHERE u.discord_id = p.discord_id))
                 AS player_avatar_url, p.is_approved AS player_is_approved,
           t.id AS team_id, t.slug AS team_slug, t.name AS team_name,
           t.color AS team_color,
           (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'slug', x.slug,
                                                         'name', x.name, 'color', x.color)
                                      ORDER BY pt.sort_order, pt.team_id), '[]'::jsonb)
              FROM player_teams pt JOIN teams x ON x.id = pt.team_id
             WHERE pt.player_id = p.id) AS teams
    FROM riot_accounts a
    LEFT JOIN players p ON p.id = a.player_id
    LEFT JOIN teams t ON t.id = {PRIMARY_TEAM_ID}
"""

# Le classement du jeu : palier, division, LP. `array_position` donne le rang de
# la valeur dans la liste de référence ; NULL (division d'un Master+) en dernier.
# Les paliers apex (Master/GM/Challenger) n'ont pas de division : Riot laisse
# parfois une ancienne division en base (compte rétrogradé puis re-promu, par
# exemple) qui ne doit JAMAIS départager deux comptes apex avant les LP - sinon un
# compte à 261 LP avec une division « I » résiduelle passerait devant un compte à
# 302 LP sans division. On neutralise donc la division pour ces paliers.
LADDER_ORDER = """
    ORDER BY array_position(%(tiers)s::text[], a.tier) DESC NULLS LAST,
             CASE WHEN a.tier = ANY(%(apex_tiers)s::text[]) THEN NULL
                  ELSE array_position(%(divisions)s::text[], a.division) END DESC NULLS LAST,
             a.league_points DESC,
             lower(coalesce(a.display_name, a.game_name)), a.id
"""
ORDER_PARAMS: dict[str, Any] = {
    "tiers": list(TIERS),
    "divisions": list(DIVISIONS),
    "apex_tiers": list(APEX_TIERS),
}


class DuplicateAccount(Exception):
    """Ce compte Riot est déjà enregistré (contrainte d'unicité sur le PUUID)."""


# --- Lecture ----------------------------------------------------------------


def list_ladder(conn: psycopg.Connection, *, visible_only: bool = True) -> list[dict[str, Any]]:
    """Le classement, du meilleur au moins bien classé."""
    where = "WHERE a.is_visible" if visible_only else ""
    return conn.execute(f"{SELECT_ACCOUNT} {where} {LADDER_ORDER}", ORDER_PARAMS).fetchall()


def list_admin(conn: psycopg.Connection) -> list[dict[str, Any]]:
    return conn.execute(f"{SELECT_ACCOUNT} {LADDER_ORDER}", ORDER_PARAMS).fetchall()


def list_for_player(
    conn: psycopg.Connection, player_id: UUID, *, visible_only: bool = True
) -> list[dict[str, Any]]:
    """Comptes d'un joueur, compte principal d'abord (c'est lui qui porte le rang affiché)."""
    where = "WHERE a.player_id = %(player_id)s" + (" AND a.is_visible" if visible_only else "")
    return conn.execute(
        f"{SELECT_ACCOUNT} {where} ORDER BY a.is_main DESC, "
        "array_position(%(tiers)s::text[], a.tier) DESC NULLS LAST, a.league_points DESC, a.id",
        {**ORDER_PARAMS, "player_id": player_id},
    ).fetchall()


def list_for_players(
    conn: psycopg.Connection, player_ids: list[UUID], *, visible_only: bool = True
) -> dict[UUID, list[dict[str, Any]]]:
    """Comptes de plusieurs joueurs d'un coup (page Équipes : une requête, pas une par joueur)."""
    if not player_ids:
        return {}
    where = "WHERE a.player_id = ANY(%(player_ids)s)"
    where += " AND a.is_visible" if visible_only else ""
    rows = conn.execute(
        f"{SELECT_ACCOUNT} {where} ORDER BY a.is_main DESC, "
        "array_position(%(tiers)s::text[], a.tier) DESC NULLS LAST, a.league_points DESC, a.id",
        {**ORDER_PARAMS, "player_ids": player_ids},
    ).fetchall()
    accounts: dict[UUID, list[dict[str, Any]]] = {}
    for row in rows:
        accounts.setdefault(row["player_id"], []).append(row)
    return accounts


def get(conn: psycopg.Connection, account_id: UUID) -> dict[str, Any] | None:
    return conn.execute(f"{SELECT_ACCOUNT} WHERE a.id = %s", (account_id,)).fetchone()


def get_by_puuid(conn: psycopg.Connection, puuid: str) -> dict[str, Any] | None:
    return conn.execute(f"{SELECT_ACCOUNT} WHERE a.puuid = %s", (puuid,)).fetchone()


def list_by_discord(conn: psycopg.Connection, discord_id: str) -> list[dict[str, Any]]:
    """Comptes visibles d'une même personne (bot Discord du classement, `/rang`)."""
    return conn.execute(
        f"{SELECT_ACCOUNT} WHERE a.discord_id = %s AND a.is_visible "
        "ORDER BY a.is_main DESC, a.created_at",
        (discord_id,),
    ).fetchall()


# Canaux « self-service » : la personne a lié le compte elle-même (bot Discord
# `/lier`, ou page Compte du site) - jamais un compte qu'un administrateur a
# rattaché à la main (`source = 'admin'`), même sur sa propre fiche.
SELF_SERVICE_SOURCES = ("bot", "site")


def count_self_service(conn: psycopg.Connection, discord_id: str) -> int:
    """Comptes que cette personne a liés elle-même, tous canaux confondus (garde-fou du plafond)."""
    row = conn.execute(
        "SELECT count(*) AS n FROM riot_accounts WHERE discord_id = %s AND source = ANY(%s)",
        (discord_id, list(SELF_SERVICE_SOURCES)),
    ).fetchone()
    return row["n"] if row else 0


def delete_self_service(
    conn: psycopg.Connection, discord_id: str, *, account_id: UUID | None = None
) -> int:
    """
    Retire le(s) compte(s) que CETTE personne a liés elle-même (`/delier`, page
    Compte : bouton de suppression, RGPD).

    Se limite volontairement aux canaux self-service : un compte qu'un
    administrateur a rattaché à la main n'est jamais supprimé ici, même si son
    `discord_id` correspond. `account_id` restreint à un seul compte (page
    Compte) ; omis, retire tous les comptes self-service de la personne
    (`/delier`).
    """
    params: tuple[Any, ...] = (discord_id, list(SELF_SERVICE_SOURCES))
    where = "discord_id = %s AND source = ANY(%s)"
    if account_id is not None:
        where = f"id = %s AND {where}"
        params = (account_id, *params)
    rows = conn.execute(f"DELETE FROM riot_accounts WHERE {where} RETURNING id", params).fetchall()
    conn.commit()
    return len(rows)


def ranks(conn: psycopg.Connection, account_id: UUID) -> list[dict[str, Any]]:
    """Rangs du compte, toutes files classées ; la SoloQ d'abord."""
    return conn.execute(
        """
        SELECT queue, tier, division, league_points, wins, losses, is_hot_streak,
               is_inactive, updated_at
        FROM riot_ranks
        WHERE account_id = %s
        ORDER BY queue <> 'RANKED_SOLO_5x5', queue
        """,
        (account_id,),
    ).fetchall()


def ranks_for_accounts(
    conn: psycopg.Connection, account_ids: list[UUID]
) -> dict[UUID, list[dict[str, Any]]]:
    """
    Rangs de plusieurs comptes d'un coup (fiches d'équipe : une requête, pas une
    par compte), SoloQ d'abord pour chacun.
    """
    if not account_ids:
        return {}
    rows = conn.execute(
        """
        SELECT account_id, queue, tier, division, league_points, wins, losses, is_hot_streak,
               is_inactive, updated_at
        FROM riot_ranks
        WHERE account_id = ANY(%s)
        ORDER BY queue <> 'RANKED_SOLO_5x5', queue
        """,
        (account_ids,),
    ).fetchall()
    grouped: dict[UUID, list[dict[str, Any]]] = {}
    for row in rows:
        grouped.setdefault(row["account_id"], []).append(row)
    return grouped


def matches(
    conn: psycopg.Connection,
    account_id: UUID,
    limit: int = 10,
    queue_id: int | None = None,
) -> list[dict[str, Any]]:
    """
    Dernières parties enregistrées du compte, de la plus récente à la plus ancienne.

    `queue_id` restreint à une file (420 = SoloQ) : la série en cours et les
    champions récents du classement ne comptent que les parties SoloQ, alors
    qu'une fiche joueur affiche tout l'historique.
    """
    return conn.execute(
        """
        SELECT m.match_id, m.queue_id, m.started_at, m.duration_seconds, m.is_remake,
               p.champion_id, p.champion_name, p.team_position, p.kills, p.deaths, p.assists,
               p.cs, p.gold_earned, p.damage_to_champions, p.vision_score, p.win
        FROM riot_match_players p
        JOIN riot_matches m ON m.id = p.match_id
        WHERE p.account_id = %(account_id)s
          AND (%(queue_id)s::int IS NULL OR m.queue_id = %(queue_id)s)
        ORDER BY m.started_at DESC
        LIMIT %(limit)s
        """,
        {"account_id": account_id, "limit": limit, "queue_id": queue_id},
    ).fetchall()


def matches_for_accounts(
    conn: psycopg.Connection,
    account_ids: list[UUID],
    *,
    limit: int = 5,
    queue_id: int | None = None,
) -> dict[UUID, list[dict[str, Any]]]:
    """
    Dernières parties de plusieurs comptes d'un coup (classement : une requête, pas
    une par ligne), les `limit` plus récentes de chaque compte.
    """
    if not account_ids:
        return {}
    rows = conn.execute(
        """
        SELECT * FROM (
            SELECT p.account_id, m.match_id, m.queue_id, m.started_at, m.duration_seconds,
                   m.is_remake, p.champion_id, p.champion_name, p.team_position, p.kills,
                   p.deaths, p.assists, p.cs, p.gold_earned, p.damage_to_champions,
                   p.vision_score, p.win,
                   row_number() OVER (PARTITION BY p.account_id ORDER BY m.started_at DESC) AS rn
            FROM riot_match_players p
            JOIN riot_matches m ON m.id = p.match_id
            WHERE p.account_id = ANY(%(account_ids)s)
              AND (%(queue_id)s::int IS NULL OR m.queue_id = %(queue_id)s)
        ) ranked
        WHERE rn <= %(limit)s
        ORDER BY account_id, started_at DESC
        """,
        {"account_ids": account_ids, "queue_id": queue_id, "limit": limit},
    ).fetchall()
    grouped: dict[UUID, list[dict[str, Any]]] = {}
    for row in rows:
        grouped.setdefault(row["account_id"], []).append(row)
    return grouped


def known_match_ids(conn: psycopg.Connection, match_ids: list[str]) -> set[str]:
    """Parmi ces parties, celles déjà en base : inutile de les redemander à Riot."""
    if not match_ids:
        return set()
    rows = conn.execute(
        "SELECT match_id FROM riot_matches WHERE match_id = ANY(%s)", (match_ids,)
    ).fetchall()
    return {row["match_id"] for row in rows}


def team_points(tier: str | None, division: str | None, league_points: int) -> int:
    """
    Points d'un joueur au podium d'équipes : Master 0 LP est le zéro, les LP s'y comptent à
    partir de Master (Grand Maître et Challenger inclus), et tout palier en dessous est NÉGATIF
    (une division vaut 100 points, un palier 400) : Diamant I 10 LP = -90, Émeraude I 90 LP = -410.
    Un joueur non classé n'a pas de score (None côté appelant, il ne compte pas).
    """
    if tier in APEX_TIERS:
        return league_points
    below_master = TIERS.index("MASTER") - TIERS.index(tier)
    rank = DIVISIONS.index(division) if division in DIVISIONS else 0
    return -below_master * 400 + rank * 100 + league_points


def team_standings(conn: psycopg.Connection) -> list[dict[str, Any]]:
    """
    Classement d'équipes du podium : somme des points (`team_points`) du compte principal de
    chaque TITULAIRE classé, aux cinq postes du jeu (`PODIUM_POSITIONS`). Remplaçants, coachs,
    managers et autres staffs ne rapportent rien, même avec un compte Riot au classement : sans
    cela, l'équipe qui compte le plus de monde l'emporterait. Un joueur non classé (UNRANKED) ou
    sans compte principal ne compte pour rien. Une équipe composée surtout de joueurs sous Master
    a donc un total négatif.
    """
    teams = conn.execute(
        """
        SELECT t.id AS team_id, t.slug, t.name, t.logo_url, t.color
        FROM teams t
        WHERE t.is_visible
        """
    ).fetchall()
    accounts = conn.execute(
        """
        SELECT pt.team_id, a.tier, a.division, a.league_points
        FROM players p
        JOIN player_teams pt ON pt.player_id = p.id
        JOIN riot_accounts a ON a.player_id = p.id AND a.is_main AND a.is_visible
                            AND a.tier <> 'UNRANKED'
        WHERE p.is_visible AND NOT p.is_substitute AND p.position = ANY(%s)
        """,
        (list(PODIUM_POSITIONS),),
    ).fetchall()
    totals: dict[UUID, list[int]] = {}
    for row in accounts:
        totals.setdefault(row["team_id"], []).append(
            team_points(row["tier"], row["division"], row["league_points"])
        )
    standings = [
        {
            **team,
            "total_league_points": sum(totals.get(team["team_id"], [])),
            "ranked_player_count": len(totals.get(team["team_id"], [])),
        }
        for team in teams
    ]
    standings.sort(
        key=lambda row: (-row["total_league_points"], row["name"].lower(), str(row["team_id"]))
    )
    return standings


# --- Partie en cours, à l'échelle du roster -----------------------------------


def live_games(conn: psycopg.Connection) -> list[dict[str, Any]]:
    """
    Tuiles de l'onglet « En ce moment » : un compte en jeu = une ligne, avec
    l'instantané de sa partie (`riot_live_games`, écrit par le suivi live).
    """
    rows = conn.execute(
        f"""
        SELECT a.id AS account_id, a.display_name, a.game_name, a.tag_line, a.platform,
               a.profile_icon_id, a.tier, a.division, a.league_points, a.player_id,
               p.handle AS player_handle, p.position AS player_position,
               COALESCE(p.avatar_url, (SELECT u.avatar_url FROM users u WHERE u.discord_id = p.discord_id))
                 AS player_avatar_url, p.is_approved AS player_is_approved,
               t.id AS team_id, t.slug AS team_slug,
               t.name AS team_name, t.color AS team_color,
               g.game_id, g.queue_id, g.started_at, g.bans, g.participants, g.checked_at
        FROM riot_accounts a
        LEFT JOIN players p ON p.id = a.player_id
        LEFT JOIN teams t ON t.id = {PRIMARY_TEAM_ID}
        JOIN riot_live_games g ON g.game_id = a.live_game_id
        WHERE a.is_in_game AND a.is_visible
        ORDER BY g.started_at ASC NULLS LAST, a.id
        """
    ).fetchall()
    _attach_participant_identities(conn, rows)
    return rows


def _attach_participant_identities(conn: psycopg.Connection, rows: list[dict[str, Any]]) -> None:
    """
    Complète, pour les participants « à nous » d'une partie en cours, le pseudo et le
    poste habituel du compte - seule une identité RIEN QUE POUR NOS COMPTES (`is_ours`),
    jamais pour les autres participants (RGPD, cf. LiveParticipant). Aucun appel Riot :
    tout vient de `riot_accounts`, déjà en base.
    """
    account_ids = {
        participant["account_id"]
        for row in rows
        for participant in row["participants"]
        if participant.get("account_id")
    }
    if not account_ids:
        return
    details = conn.execute(
        """
        SELECT a.id, a.display_name, a.game_name, p.handle AS player_handle,
               p.position AS player_position
        FROM riot_accounts a
        LEFT JOIN players p ON p.id = a.player_id
        WHERE a.id = ANY(%(ids)s)
        """,
        {"ids": list(account_ids)},
    ).fetchall()
    by_id = {str(detail["id"]): detail for detail in details}
    for row in rows:
        for participant in row["participants"]:
            detail = by_id.get(participant.get("account_id"))
            if not detail:
                continue
            participant["display_name"] = (
                detail["player_handle"] or detail["display_name"] or detail["game_name"]
            )
            participant["player_position"] = detail["player_position"]


def save_live_game(
    conn: psycopg.Connection,
    *,
    game_id: str,
    platform: str,
    queue_id: int | None,
    started_at: Any,
    bans: list[dict[str, Any]],
    participants: list[dict[str, Any]],
) -> None:
    """Instantané d'une partie en cours (upsert par `game_id`, jamais historisé)."""
    conn.execute(
        """
        INSERT INTO riot_live_games (game_id, platform, queue_id, started_at, bans,
                                     participants, checked_at)
        VALUES (%(game_id)s, %(platform)s, %(queue_id)s, %(started_at)s, %(bans)s,
                %(participants)s, now())
        ON CONFLICT (game_id) DO UPDATE
        SET platform = EXCLUDED.platform, queue_id = EXCLUDED.queue_id,
            started_at = EXCLUDED.started_at, bans = EXCLUDED.bans,
            participants = EXCLUDED.participants, checked_at = now()
        """,
        {
            "game_id": game_id,
            "platform": platform,
            "queue_id": queue_id,
            "started_at": started_at,
            "bans": Jsonb(bans),
            "participants": Jsonb(participants),
        },
    )


def purge_orphan_live_games(conn: psycopg.Connection) -> None:
    """Oublie les parties que plus aucun de nos comptes ne signale en cours."""
    conn.execute(
        """
        DELETE FROM riot_live_games g
        WHERE NOT EXISTS (
            SELECT 1 FROM riot_accounts a WHERE a.live_game_id = g.game_id AND a.is_in_game
        )
        """
    )


# --- Écriture (administration, bot) -----------------------------------------


def create(
    conn: psycopg.Connection,
    data: RiotAccountIn,
    *,
    puuid: str,
    game_name: str,
    tag_line: str,
    platform: str,
) -> dict[str, Any]:
    """
    Enregistre un compte dont le PUUID a déjà été résolu auprès de Riot.

    Le Riot ID passé est celui que Riot renvoie, pas celui saisi : un joueur qui
    se renomme reste retrouvable, et la casse est celle du jeu.
    """
    try:
        row = conn.execute(
            """
            INSERT INTO riot_accounts (discord_id, player_id, is_main, display_name, source,
                                       puuid, game_name, tag_line, platform, is_visible)
            VALUES (%(discord_id)s, %(player_id)s, %(is_main)s, %(display_name)s, %(source)s,
                    %(puuid)s, %(game_name)s, %(tag_line)s, %(platform)s, %(is_visible)s)
            RETURNING id
            """,
            {
                "discord_id": data.discord_id,
                "player_id": data.player_id,
                "is_main": data.is_main,
                "display_name": data.display_name,
                "source": data.source,
                "puuid": puuid,
                "game_name": game_name,
                "tag_line": tag_line,
                "platform": platform,
                "is_visible": data.is_visible,
            },
        ).fetchone()
    except psycopg.errors.UniqueViolation:
        conn.rollback()
        raise DuplicateAccount from None
    assert row is not None
    if data.player_id and data.is_main:
        _clear_other_mains(conn, data.player_id, row["id"])
    conn.commit()
    created = get(conn, row["id"])
    assert created is not None
    return created


def update(
    conn: psycopg.Connection, account_id: UUID, data: RiotAccountPatch
) -> dict[str, Any] | None:
    row = conn.execute(
        """
        UPDATE riot_accounts
        SET display_name = %(display_name)s, player_id = %(player_id)s, is_main = %(is_main)s,
            discord_id = %(discord_id)s, is_visible = %(is_visible)s, is_verified = %(is_verified)s
        WHERE id = %(id)s
        RETURNING id
        """,
        {**data.model_dump(), "id": account_id},
    ).fetchone()
    if row is None:
        conn.commit()
        return None
    if data.player_id and data.is_main:
        _clear_other_mains(conn, data.player_id, account_id)
    conn.commit()
    return get(conn, account_id)


def delete(conn: psycopg.Connection, account_id: UUID) -> bool:
    deleted = conn.execute(
        "DELETE FROM riot_accounts WHERE id = %s RETURNING id", (account_id,)
    ).fetchone()
    conn.commit()
    return deleted is not None


def _clear_other_mains(conn: psycopg.Connection, player_id: UUID, keep: UUID) -> None:
    """Un joueur n'a qu'un compte principal : désigner le nouveau démet l'ancien."""
    conn.execute(
        "UPDATE riot_accounts SET is_main = false WHERE player_id = %s AND id <> %s",
        (player_id, keep),
    )


# --- Écriture (synchronisation) ---------------------------------------------
# Appelée uniquement par riot_refresh.py, une fois les données reçues de Riot.


def save_identity(
    conn: psycopg.Connection,
    account_id: UUID,
    *,
    game_name: str,
    tag_line: str,
    profile_icon_id: int | None,
    summoner_level: int | None,
) -> None:
    """Riot ID (il change si le joueur se renomme), icône de profil et niveau."""
    conn.execute(
        """
        UPDATE riot_accounts
        SET game_name = %s, tag_line = %s, profile_icon_id = %s, summoner_level = %s,
            identity_refreshed_at = now()
        WHERE id = %s
        """,
        (game_name, tag_line, profile_icon_id, summoner_level, account_id),
    )


def save_top_champions(
    conn: psycopg.Connection, account_id: UUID, champions: list[dict[str, Any]]
) -> None:
    """Champions les plus maîtrisés du compte : [{ "id", "points" }, …], du plus au moins maîtrisé."""
    conn.execute(
        "UPDATE riot_accounts SET top_champions = %s WHERE id = %s",
        (Jsonb(champions), account_id),
    )


def save_ranks(conn: psycopg.Connection, account_id: UUID, entries: list[dict[str, Any]]) -> None:
    """
    Enregistre les rangs reçus (une ligne par file) et recopie la SoloQ sur le compte.

    Un compte qui n'est plus classé dans une file conserve sa ligne, avec ses
    dernières valeurs connues : Riot ne distingue pas « non classé » de « pas
    encore de partie », et effacer ferait perdre l'historique d'affichage. La
    remise à zéro du cache SoloQ, elle, est explicite (`solo` absent).
    """
    for entry in entries:
        conn.execute(
            """
            INSERT INTO riot_ranks (account_id, queue, tier, division, league_points, wins,
                                    losses, is_hot_streak, is_inactive, updated_at)
            VALUES (%(account_id)s, %(queue)s, %(tier)s, %(division)s, %(league_points)s,
                    %(wins)s, %(losses)s, %(is_hot_streak)s, %(is_inactive)s, now())
            ON CONFLICT (account_id, queue) DO UPDATE
            SET tier = EXCLUDED.tier, division = EXCLUDED.division,
                league_points = EXCLUDED.league_points, wins = EXCLUDED.wins,
                losses = EXCLUDED.losses, is_hot_streak = EXCLUDED.is_hot_streak,
                is_inactive = EXCLUDED.is_inactive, updated_at = now()
            """,
            {**entry, "account_id": account_id},
        )


def save_solo_cache(
    conn: psycopg.Connection,
    account_id: UUID,
    *,
    tier: str,
    division: str | None,
    league_points: int,
    wins: int,
    losses: int,
) -> None:
    """Recopie la SoloQ sur la ligne du compte, pour que le classement se lise d'un bloc."""
    conn.execute(
        """
        UPDATE riot_accounts
        SET tier = %s, division = %s, league_points = %s, wins = %s, losses = %s
        WHERE id = %s
        """,
        (tier, division, league_points, wins, losses, account_id),
    )


def save_live(conn: psycopg.Connection, account_id: UUID, game: dict[str, Any] | None) -> None:
    """Partie en cours (ou son absence) : `live_checked_at` est écrit dans les deux cas."""
    if game is None:
        conn.execute(
            """
            UPDATE riot_accounts
            SET is_in_game = false, live_game_id = NULL, live_queue_id = NULL,
                live_champion_id = NULL, live_started_at = NULL, live_checked_at = now()
            WHERE id = %s
            """,
            (account_id,),
        )
        return
    conn.execute(
        """
        UPDATE riot_accounts
        SET is_in_game = true, live_game_id = %(game_id)s, live_queue_id = %(queue_id)s,
            live_champion_id = %(champion_id)s, live_started_at = %(started_at)s,
            live_checked_at = now()
        WHERE id = %(id)s
        """,
        {**game, "id": account_id},
    )


def save_match(
    conn: psycopg.Connection, match: dict[str, Any], participants: list[dict[str, Any]]
) -> None:
    """
    Enregistre une partie et la performance de NOS comptes qui y figurent.

    Réenregistrer la même partie est sans effet (ON CONFLICT) : la
    synchronisation peut être relancée sans créer de doublon.
    """
    row = conn.execute(
        """
        INSERT INTO riot_matches (match_id, platform, queue_id, game_mode, game_version,
                                  started_at, duration_seconds, is_remake)
        VALUES (%(match_id)s, %(platform)s, %(queue_id)s, %(game_mode)s, %(game_version)s,
                %(started_at)s, %(duration_seconds)s, %(is_remake)s)
        ON CONFLICT (match_id) DO UPDATE SET queue_id = EXCLUDED.queue_id
        RETURNING id
        """,
        match,
    ).fetchone()
    assert row is not None
    for participant in participants:
        conn.execute(
            """
            INSERT INTO riot_match_players (match_id, account_id, champion_id, champion_name,
                                            team_position, kills, deaths, assists, cs,
                                            gold_earned, damage_to_champions, vision_score,
                                            team_id, win)
            VALUES (%(match_id)s, %(account_id)s, %(champion_id)s, %(champion_name)s,
                    %(team_position)s, %(kills)s, %(deaths)s, %(assists)s, %(cs)s,
                    %(gold_earned)s, %(damage_to_champions)s, %(vision_score)s, %(team_id)s,
                    %(win)s)
            ON CONFLICT (match_id, account_id) DO NOTHING
            """,
            {**participant, "match_id": row["id"]},
        )


def save_recent_form(
    conn: psycopg.Connection,
    account_id: UUID,
    *,
    champions: list[dict[str, Any]],
    streak: int,
    last_match_at: Any,
) -> None:
    """Champions récents, série en cours et dernière partie - calculés sur l'historique."""
    conn.execute(
        """
        UPDATE riot_accounts
        SET recent_champions = %s, streak = %s, last_match_at = %s, matches_refreshed_at = now()
        WHERE id = %s
        """,
        (Jsonb(champions), streak, last_match_at, account_id),
    )


def save_result(conn: psycopg.Connection, account_id: UUID, error: str | None) -> None:
    """Clôt un rafraîchissement : horodatage si tout s'est bien passé, motif sinon."""
    if error is None:
        conn.execute(
            "UPDATE riot_accounts SET refreshed_at = now(), refresh_error = NULL WHERE id = %s",
            (account_id,),
        )
    else:
        conn.execute(
            "UPDATE riot_accounts SET refresh_error = %s WHERE id = %s",
            (error[:255], account_id),
        )
    conn.commit()
