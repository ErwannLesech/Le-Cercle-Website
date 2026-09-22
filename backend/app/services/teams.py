"""
Équipes et joueurs de la structure (tables `teams` et `players`).

Lecture publique pour la page de présentation des équipes, gestion par
l'administration. Les comptes Riot rattachés (et donc les rangs) viennent de
`riot_accounts.py` : ce module ne connaît pas Riot, il ne fait que des
personnes et des effectifs.

Ordre d'affichage d'un effectif : `sort_order` (l'administration a le dernier
mot), puis titulaires avant remplaçants, puis l'ordre des postes du jeu (top,
jungle, mid, adc, support, puis le staff), puis le pseudo.
"""

from typing import Any
from uuid import UUID

import psycopg
from psycopg.errors import UniqueViolation
from psycopg.types.json import Jsonb

from app.models.player import PLAYER_POSITIONS, PlayerIn, TeamIn
from app.services.posts import candidate_slug, slugify

MAX_SLUG_ATTEMPTS = 20

SELECT_TEAM = """
    SELECT t.id, t.slug, t.name, t.game, t.division, t.logo_url, t.description,
           t.description_en, t.sort_order, t.is_visible, t.created_at,
           (SELECT count(*) FROM players p WHERE p.team_id = t.id) AS player_count
    FROM teams t
"""
TEAM_ORDER = "ORDER BY t.sort_order, lower(t.name), t.id"

SELECT_PLAYER = """
    SELECT p.id, p.team_id, p.discord_id, p.handle, p.position, p.is_substitute, p.avatar_url,
           p.country, p.description, p.description_en, p.socials, p.joined_on, p.sort_order,
           p.is_visible, p.created_at, t.name AS team_name
    FROM players p
    LEFT JOIN teams t ON t.id = p.team_id
"""
PLAYER_ORDER = """
    ORDER BY p.sort_order, p.is_substitute,
             array_position(%(positions)s::text[], p.position), lower(p.handle), p.id
"""
PLAYER_ORDER_PARAMS: dict[str, Any] = {"positions": list(PLAYER_POSITIONS)}


class SlugTaken(Exception):
    """L'adresse (slug) demandée explicitement est déjà utilisée par une autre équipe."""


# --- Équipes ----------------------------------------------------------------


def list_teams(conn: psycopg.Connection, *, visible_only: bool = True) -> list[dict[str, Any]]:
    where = "WHERE t.is_visible" if visible_only else ""
    return conn.execute(f"{SELECT_TEAM} {where} {TEAM_ORDER}").fetchall()


def get_team(conn: psycopg.Connection, team_id: UUID) -> dict[str, Any] | None:
    return conn.execute(f"{SELECT_TEAM} WHERE t.id = %s", (team_id,)).fetchone()


def get_team_by_slug(conn: psycopg.Connection, slug: str) -> dict[str, Any] | None:
    return conn.execute(f"{SELECT_TEAM} WHERE t.slug = %s", (slug,)).fetchone()


def _team_fields(data: TeamIn) -> dict[str, Any]:
    return data.model_dump(exclude={"slug"})


def create_team(conn: psycopg.Connection, data: TeamIn) -> dict[str, Any]:
    """Sans slug demandé, il vient du nom et reçoit un suffixe numérique s'il est déjà pris."""
    base = data.slug or slugify(data.name)
    attempts = 1 if data.slug else MAX_SLUG_ATTEMPTS
    for attempt in range(1, attempts + 1):
        try:
            with conn.transaction():  # point de sauvegarde : l'échec n'annule pas le reste
                row = conn.execute(
                    """
                    INSERT INTO teams (slug, name, game, division, logo_url, description,
                                       description_en, sort_order, is_visible)
                    VALUES (%(slug)s, %(name)s, %(game)s, %(division)s, %(logo_url)s,
                            %(description)s, %(description_en)s, %(sort_order)s, %(is_visible)s)
                    RETURNING id
                    """,
                    {**_team_fields(data), "slug": candidate_slug(base, attempt)},
                ).fetchone()
        except UniqueViolation:
            continue
        conn.commit()
        assert row is not None
        created = get_team(conn, row["id"])
        assert created is not None
        return created
    raise SlugTaken


def update_team(conn: psycopg.Connection, team_id: UUID, data: TeamIn) -> dict[str, Any] | None:
    """Un slug laissé vide conserve l'adresse actuelle : les liens déjà partagés survivent."""
    try:
        row = conn.execute(
            """
            UPDATE teams
            SET slug = coalesce(%(slug)s, slug), name = %(name)s, game = %(game)s,
                division = %(division)s, logo_url = %(logo_url)s, description = %(description)s,
                description_en = %(description_en)s, sort_order = %(sort_order)s,
                is_visible = %(is_visible)s
            WHERE id = %(id)s
            RETURNING id
            """,
            {**_team_fields(data), "slug": data.slug, "id": team_id},
        ).fetchone()
    except UniqueViolation:
        conn.rollback()
        raise SlugTaken from None
    conn.commit()
    return get_team(conn, row["id"]) if row else None


def delete_team(conn: psycopg.Connection, team_id: UUID) -> bool:
    """Les joueurs de l'équipe ne sont pas supprimés : ils se retrouvent sans équipe."""
    deleted = conn.execute("DELETE FROM teams WHERE id = %s RETURNING id", (team_id,)).fetchone()
    conn.commit()
    return deleted is not None


# --- Joueurs ----------------------------------------------------------------


def list_players(
    conn: psycopg.Connection,
    *,
    team_id: UUID | None = None,
    without_team: bool = False,
    visible_only: bool = True,
) -> list[dict[str, Any]]:
    """
    Effectif. `team_id` restreint à une équipe, `without_team` aux joueurs sans équipe
    (staff, joueurs en pause), sinon tout le monde.
    """
    filters = []
    if visible_only:
        filters.append("p.is_visible")
    if team_id is not None:
        filters.append("p.team_id = %(team_id)s")
    elif without_team:
        filters.append("p.team_id IS NULL")
    where = f"WHERE {' AND '.join(filters)}" if filters else ""
    return conn.execute(
        f"{SELECT_PLAYER} {where} {PLAYER_ORDER}",
        {**PLAYER_ORDER_PARAMS, "team_id": team_id},
    ).fetchall()


def get_player(conn: psycopg.Connection, player_id: UUID) -> dict[str, Any] | None:
    return conn.execute(f"{SELECT_PLAYER} WHERE p.id = %s", (player_id,)).fetchone()


def get_player_by_handle(conn: psycopg.Connection, handle: str) -> dict[str, Any] | None:
    """Recherche par pseudo, sans tenir compte de la casse (script en ligne de commande)."""
    return conn.execute(
        f"{SELECT_PLAYER} WHERE lower(p.handle) = lower(%s)", (handle,)
    ).fetchone()


def _player_fields(data: PlayerIn) -> dict[str, Any]:
    return {**data.model_dump(), "socials": Jsonb(data.socials)}


def create_player(conn: psycopg.Connection, data: PlayerIn) -> dict[str, Any]:
    row = conn.execute(
        """
        INSERT INTO players (team_id, discord_id, handle, position, is_substitute, avatar_url,
                             country, description, description_en, socials, joined_on,
                             sort_order, is_visible)
        VALUES (%(team_id)s, %(discord_id)s, %(handle)s, %(position)s, %(is_substitute)s,
                %(avatar_url)s, %(country)s, %(description)s, %(description_en)s, %(socials)s,
                %(joined_on)s, %(sort_order)s, %(is_visible)s)
        RETURNING id
        """,
        _player_fields(data),
    ).fetchone()
    conn.commit()
    assert row is not None
    created = get_player(conn, row["id"])
    assert created is not None
    return created


def update_player(
    conn: psycopg.Connection, player_id: UUID, data: PlayerIn
) -> dict[str, Any] | None:
    row = conn.execute(
        """
        UPDATE players
        SET team_id = %(team_id)s, discord_id = %(discord_id)s, handle = %(handle)s,
            position = %(position)s, is_substitute = %(is_substitute)s,
            avatar_url = %(avatar_url)s, country = %(country)s, description = %(description)s,
            description_en = %(description_en)s, socials = %(socials)s, joined_on = %(joined_on)s,
            sort_order = %(sort_order)s, is_visible = %(is_visible)s, updated_at = now()
        WHERE id = %(id)s
        RETURNING id
        """,
        {**_player_fields(data), "id": player_id},
    ).fetchone()
    conn.commit()
    return get_player(conn, row["id"]) if row else None


def delete_player(conn: psycopg.Connection, player_id: UUID) -> bool:
    """
    Supprime la fiche. Ses comptes Riot restent au classement, simplement
    détachés (`riot_accounts.player_id` repasse à NULL).
    """
    deleted = conn.execute(
        "DELETE FROM players WHERE id = %s RETURNING id", (player_id,)
    ).fetchone()
    conn.commit()
    return deleted is not None
