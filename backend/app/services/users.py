"""Comptes du site (table `users`) : lecture et création à la connexion Discord."""

from typing import Any

import psycopg

from app.core.config import settings

USER_COLUMNS = (
    "id, discord_id, display_name, avatar_url, banner_url, is_admin, is_approved, locale, theme"
)


def get_by_id(conn: psycopg.Connection, user_id: str) -> dict[str, Any] | None:
    return conn.execute(f"SELECT {USER_COLUMNS} FROM users WHERE id = %s", (user_id,)).fetchone()


def get_by_discord_id(conn: psycopg.Connection, discord_id: str) -> dict[str, Any] | None:
    return conn.execute(
        f"SELECT {USER_COLUMNS} FROM users WHERE discord_id = %s", (discord_id,)
    ).fetchone()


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
    promote = discord_id in settings.admin_discord_id_set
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
    conn.commit()
    return row
