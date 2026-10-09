"""Comptes du site (table `users`) : lecture et création à la connexion Discord."""

from typing import Any

import psycopg

from app.core.config import settings

USER_COLUMNS = (
    "id, discord_id, display_name, avatar_url, banner_url, is_admin, is_approved, locale, theme"
)


def _with_player_roles(
    conn: psycopg.Connection, row: dict[str, Any] | None
) -> dict[str, Any] | None:
    """
    Ajoute au compte les rôles de la fiche joueur liée au même Discord (la plus ancienne,
    comme `teams.get_player_by_discord`) : `players.admin_roles` est la seule source des
    rôles, et c'est cette valeur que lisent les droits d'accès. Même fiche pour le droit
    d'écrire des actualités (`can_contribute`).
    """
    if row is None:
        return None
    sheet = conn.execute(
        "SELECT admin_roles, is_approved, is_locked FROM players WHERE discord_id = %s "
        "ORDER BY created_at LIMIT 1",
        (row["discord_id"],),
    ).fetchone()
    row["admin_roles"] = list(sheet["admin_roles"]) if sheet else []
    # Écrire des actualités (modérées) : réservé aux fiches « certifiées par Le Cercle »
    # (`players.is_approved`, cochée en administration) - décision du 2026-10-07.
    # Une fiche verrouillée par la modération n'écrit plus (décision du 2026-10-09).
    row["can_contribute"] = bool(sheet and sheet["is_approved"] and not sheet["is_locked"])
    # Les administrateurs « racine » (ADMIN_DISCORD_IDS) le sont à chaque requête, sans
    # attendre une reconnexion, et ne peuvent pas être destitués depuis le site : ce sont eux
    # qui nomment les autres administrateurs (page Permissions).
    row["is_root"] = row["discord_id"] in settings.admin_discord_id_set
    row["is_admin"] = row["is_admin"] or row["is_root"]
    return row


def get_by_id(conn: psycopg.Connection, user_id: str) -> dict[str, Any] | None:
    return _with_player_roles(
        conn, conn.execute(f"SELECT {USER_COLUMNS} FROM users WHERE id = %s", (user_id,)).fetchone()
    )


def get_by_discord_id(conn: psycopg.Connection, discord_id: str) -> dict[str, Any] | None:
    return _with_player_roles(
        conn,
        conn.execute(
            f"SELECT {USER_COLUMNS} FROM users WHERE discord_id = %s", (discord_id,)
        ).fetchone(),
    )


def sign_in(
    conn: psycopg.Connection,
    discord_id: str,
    display_name: str,
    avatar_url: str | None,
    banner_url: str | None,
    *,
    create: bool,
) -> dict[str, Any] | None:
    """
    Enregistre une connexion Discord et renvoie le compte.

    - Compte existant : le pseudo, l'avatar et la bannière sont resynchronisés
      avec Discord, et le compte devient administrateur s'il figure dans
      `ADMIN_DISCORD_IDS` (jamais l'inverse).
    - Compte inexistant : créé seulement si `create` (l'inscription exige que la
      personne ait explicitement accepté les conditions), sinon None.
    """
    invited = conn.execute(
        "SELECT 1 FROM players WHERE discord_id = %s AND admin_invited LIMIT 1", (discord_id,)
    ).fetchone()
    promote = discord_id in settings.admin_discord_id_set or invited is not None
    if not create and get_by_discord_id(conn, discord_id) is None:
        return None
    # ON CONFLICT : deux connexions simultanées d'une même personne ne plantent pas.
    row = conn.execute(
        f"""
        INSERT INTO users (discord_id, display_name, avatar_url, banner_url, is_admin,
                           terms_accepted_at, terms_version)
        VALUES (%(discord_id)s, %(name)s, %(avatar_url)s, %(banner_url)s, %(promote)s, now(),
                %(terms_version)s)
        ON CONFLICT (discord_id) DO UPDATE
            SET display_name = EXCLUDED.display_name,
                avatar_url = EXCLUDED.avatar_url,
                banner_url = EXCLUDED.banner_url,
                is_admin = users.is_admin OR EXCLUDED.is_admin,
                updated_at = now()
        RETURNING {USER_COLUMNS}
        """,
        {
            "discord_id": discord_id,
            "name": display_name,
            "avatar_url": avatar_url,
            "banner_url": banner_url,
            "promote": promote,
            "terms_version": settings.terms_version,
        },
    ).fetchone()
    if invited:  # invitation consommée : `users.is_admin` prend le relais
        conn.execute(
            "UPDATE players SET admin_invited = false WHERE discord_id = %s", (discord_id,)
        )
    conn.commit()
    return _with_player_roles(conn, row)


PEOPLE_SELECT = """
    WITH ids AS (
        SELECT discord_id FROM users
        UNION SELECT discord_id FROM players WHERE discord_id IS NOT NULL
    )
    SELECT i.discord_id, u.display_name,
           (COALESCE(u.is_admin, false) OR COALESCE(p.admin_invited, false)
            OR i.discord_id = ANY(%(root_ids)s)) AS is_admin,
           u.id IS NOT NULL AS has_account, p.id AS player_id, p.handle,
           COALESCE(p.admin_roles, '{}') AS admin_roles,
           (SELECT string_agg(t.name, ', ' ORDER BY pt.sort_order, pt.team_id)
              FROM player_teams pt JOIN teams t ON t.id = pt.team_id
             WHERE pt.player_id = p.id) AS team_name,
           i.discord_id = ANY(%(root_ids)s) AS is_root
    FROM ids i
    LEFT JOIN users u ON u.discord_id = i.discord_id
    LEFT JOIN LATERAL (
        SELECT id, handle, admin_roles, admin_invited FROM players
        WHERE discord_id = i.discord_id ORDER BY created_at LIMIT 1
    ) p ON true
"""


def list_people(
    conn: psycopg.Connection, *, query: str | None = None, listed_only: bool = False
) -> list[dict[str, Any]]:
    """
    Personnes (compte du site et/ou fiche joueur, réunis par `discord_id`) pour la page
    Permissions : `listed_only` = celles qui ont déjà des droits (administrateur ou au moins
    un rôle) ; `query` = recherche par pseudo (fiche ou compte) parmi tout le monde.
    """
    where = ["true"]
    params: dict[str, Any] = {"root_ids": sorted(settings.admin_discord_id_set)}
    if listed_only:
        where.append(
            "(COALESCE(u.is_admin, false) OR COALESCE(p.admin_invited, false)"
            " OR i.discord_id = ANY(%(root_ids)s)"
            " OR cardinality(COALESCE(p.admin_roles, '{}')) > 0)"
        )
    if query:
        where.append("(p.handle ILIKE %(q)s OR u.display_name ILIKE %(q)s)")
        params["q"] = f"%{query.replace('%', '').replace('_', '')}%"
    return conn.execute(
        f"{PEOPLE_SELECT} WHERE {' AND '.join(where)} "
        "ORDER BY (COALESCE(u.is_admin, false) OR COALESCE(p.admin_invited, false)"
        " OR i.discord_id = ANY(%(root_ids)s)) DESC, lower(COALESCE(p.handle, u.display_name)) "
        "LIMIT 100",
        params,
    ).fetchall()


def get_person(conn: psycopg.Connection, discord_id: str) -> dict[str, Any] | None:
    return conn.execute(
        f"{PEOPLE_SELECT} WHERE i.discord_id = %(discord_id)s",
        {"discord_id": discord_id, "root_ids": sorted(settings.admin_discord_id_set)},
    ).fetchone()


def set_admin(conn: psycopg.Connection, discord_id: str, is_admin: bool) -> None:
    """
    Passe une personne administrateur ou non. Avec un compte du site : `users.is_admin`.
    Sans compte (jamais connectée) : une invitation sur sa fiche (qui doit exister), appliquée
    à la création du compte.
    """
    account = conn.execute(
        "UPDATE users SET is_admin = %s, updated_at = now() WHERE discord_id = %s RETURNING id",
        (is_admin, discord_id),
    ).fetchone()
    conn.execute(
        "UPDATE players SET admin_invited = %s WHERE discord_id = %s",
        (is_admin and account is None, discord_id),
    )
    conn.commit()


def set_roles(conn: psycopg.Connection, discord_id: str, roles: list[str]) -> None:
    """Écrit les rôles sur la fiche la plus ancienne de ce Discord (elle doit exister)."""
    conn.execute(
        """
        UPDATE players SET admin_roles = %s
        WHERE id = (SELECT id FROM players WHERE discord_id = %s ORDER BY created_at LIMIT 1)
        """,
        (roles, discord_id),
    )
    conn.commit()
