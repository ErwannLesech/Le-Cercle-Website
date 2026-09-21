"""
Créateurs (table `creators`) : lecture publique, gestion par l'administration, et suivi
du statut « En direct » (abonnements Twitch EventSub, cf. app/services/twitch.py).

Ordre d'affichage : créateurs en direct d'abord, puis `sort_order`, puis pseudo.

Le suivi Twitch est « au mieux » : une chaîne introuvable ou un Twitch injoignable ne
bloque jamais l'enregistrement d'une fiche (elle est créée, sans suivi) ; l'erreur est
journalisée et l'administration peut relancer le suivi (`sync_tracking`).
"""

import logging
from typing import Any
from uuid import UUID

import psycopg
from psycopg.types.json import Jsonb

from app.models.creator import CreatorIn, is_tracked
from app.services import twitch

logger = logging.getLogger("uvicorn.error")

SELECT_CREATOR = """
    SELECT c.id, c.handle, c.twitch_login, c.twitch_user_id, c.twitch_sub_online_id,
           c.twitch_sub_offline_id, c.avatar_url, c.game, c.role, c.role_en, c.description,
           c.description_en, c.socials, c.is_live, c.sort_order, c.is_visible, c.created_at
    FROM creators c
"""
ORDER = "ORDER BY c.is_live DESC, c.sort_order, lower(c.handle), c.id"


class DuplicateTwitchLogin(Exception):
    """Cette chaîne Twitch est déjà dans le roster."""


def _params(data: CreatorIn) -> dict[str, Any]:
    return {**data.model_dump(), "socials": Jsonb(data.socials)}


def list_visible(conn: psycopg.Connection) -> list[dict[str, Any]]:
    return conn.execute(f"{SELECT_CREATOR} WHERE c.is_visible {ORDER}").fetchall()


def list_admin(conn: psycopg.Connection) -> list[dict[str, Any]]:
    return conn.execute(f"{SELECT_CREATOR} {ORDER}").fetchall()


def get_admin(conn: psycopg.Connection, creator_id: UUID) -> dict[str, Any] | None:
    return conn.execute(f"{SELECT_CREATOR} WHERE c.id = %s", (creator_id,)).fetchone()


def create(conn: psycopg.Connection, data: CreatorIn) -> dict[str, Any]:
    try:
        row = conn.execute(
            """
            INSERT INTO creators (handle, twitch_login, avatar_url, game, role, role_en,
                                  description, description_en, socials, sort_order, is_visible)
            VALUES (%(handle)s, %(twitch_login)s, %(avatar_url)s, %(game)s, %(role)s, %(role_en)s,
                    %(description)s, %(description_en)s, %(socials)s, %(sort_order)s,
                    %(is_visible)s)
            RETURNING id
            """,
            _params(data),
        ).fetchone()
    except psycopg.errors.UniqueViolation:
        conn.rollback()
        raise DuplicateTwitchLogin from None
    conn.commit()
    assert row is not None
    created = get_admin(conn, row["id"])
    assert created is not None
    return created


def update(conn: psycopg.Connection, creator_id: UUID, data: CreatorIn) -> dict[str, Any] | None:
    """
    Changer de chaîne Twitch efface son suivi (identifiant, abonnements, badge) : c'est à
    l'appelant de désabonner l'ancienne chaîne (`release_tracking`) puis de suivre la nouvelle.
    """
    try:
        row = conn.execute(
            """
            UPDATE creators
            SET handle = %(handle)s, avatar_url = %(avatar_url)s, game = %(game)s,
                role = %(role)s, role_en = %(role_en)s, description = %(description)s,
                description_en = %(description_en)s, socials = %(socials)s,
                sort_order = %(sort_order)s, is_visible = %(is_visible)s,
                twitch_user_id = CASE WHEN twitch_login = %(twitch_login)s THEN twitch_user_id END,
                twitch_sub_online_id =
                    CASE WHEN twitch_login = %(twitch_login)s THEN twitch_sub_online_id END,
                twitch_sub_offline_id =
                    CASE WHEN twitch_login = %(twitch_login)s THEN twitch_sub_offline_id END,
                is_live = is_live AND twitch_login = %(twitch_login)s,
                twitch_login = %(twitch_login)s
            WHERE id = %(id)s
            RETURNING id
            """,
            {**_params(data), "id": creator_id},
        ).fetchone()
    except psycopg.errors.UniqueViolation:
        conn.rollback()
        raise DuplicateTwitchLogin from None
    conn.commit()
    return get_admin(conn, row["id"]) if row else None


def delete(conn: psycopg.Connection, creator_id: UUID) -> bool:
    deleted = conn.execute(
        "DELETE FROM creators WHERE id = %s RETURNING id", (creator_id,)
    ).fetchone()
    conn.commit()
    return deleted is not None


# --- Statut « En direct » ---


def set_live(conn: psycopg.Connection, creator_id: UUID, is_live: bool) -> dict[str, Any] | None:
    """Bascule manuelle depuis l'administration (test de l'affichage, badge resté bloqué)."""
    row = conn.execute(
        "UPDATE creators SET is_live = %s WHERE id = %s RETURNING id", (is_live, creator_id)
    ).fetchone()
    conn.commit()
    return get_admin(conn, row["id"]) if row else None


def set_live_by_twitch_user(conn: psycopg.Connection, twitch_user_id: str, is_live: bool) -> None:
    """Écriture idempotente : une notification reçue deux fois est sans effet."""
    conn.execute(
        "UPDATE creators SET is_live = %s WHERE twitch_user_id = %s AND is_live <> %s",
        (is_live, twitch_user_id, is_live),
    )
    conn.commit()


def forget_subscription(conn: psycopg.Connection, subscription_id: str) -> None:
    """Twitch a révoqué un abonnement : la chaîne n'est plus suivie tant qu'on ne relance pas."""
    conn.execute(
        """
        UPDATE creators
        SET twitch_sub_online_id = CASE WHEN twitch_sub_online_id = %(id)s THEN NULL
                                        ELSE twitch_sub_online_id END,
            twitch_sub_offline_id = CASE WHEN twitch_sub_offline_id = %(id)s THEN NULL
                                         ELSE twitch_sub_offline_id END
        WHERE twitch_sub_online_id = %(id)s OR twitch_sub_offline_id = %(id)s
        """,
        {"id": subscription_id},
    )
    conn.commit()


# --- Suivi Twitch (abonnements EventSub) ---


def sync_tracking(conn: psycopg.Connection, row: dict[str, Any]) -> dict[str, Any]:
    """
    Met en place les abonnements manquants de la chaîne (idempotent) et lit son état
    actuel, pour que le badge soit juste dès l'ajout. Lève `twitch.TwitchError`.
    """
    user_id = row["twitch_user_id"]
    if not user_id:
        user_id = twitch.find_user_id(row["twitch_login"])
        if user_id is None:
            raise twitch.TwitchError(f"Chaîne Twitch « {row['twitch_login']} » introuvable")
    online, offline = row["twitch_sub_online_id"], row["twitch_sub_offline_id"]
    if not (online and offline):
        online, offline = twitch.subscribe_stream_events(user_id)
    live = twitch.is_live(user_id)
    try:
        conn.execute(
            """
            UPDATE creators
            SET twitch_user_id = %s, twitch_sub_online_id = %s, twitch_sub_offline_id = %s,
                is_live = %s
            WHERE id = %s
            """,
            (user_id, online, offline, live, row["id"]),
        )
    except psycopg.errors.UniqueViolation:  # même chaîne Twitch sous un autre login
        conn.rollback()
        raise twitch.TwitchError(
            "Cette chaîne Twitch est déjà suivie sur une autre fiche"
        ) from None
    conn.commit()
    tracked = get_admin(conn, row["id"])
    assert tracked is not None
    return tracked


def track_if_possible(conn: psycopg.Connection, row: dict[str, Any]) -> dict[str, Any]:
    """Suivi « au mieux » à l'enregistrement d'une fiche : ne lève jamais d'erreur Twitch."""
    if is_tracked(row) or not twitch.is_configured():
        return row
    try:
        return sync_tracking(conn, row)
    except twitch.TwitchError as error:
        logger.warning("Suivi Twitch de %s non activé : %s", row["twitch_login"], error)
        return row


def release_tracking(row: dict[str, Any]) -> None:
    """Désabonne la chaîne (au mieux) : à appeler avant de la supprimer ou de la remplacer."""
    if not twitch.is_configured():
        return
    for subscription_id in (row["twitch_sub_online_id"], row["twitch_sub_offline_id"]):
        if subscription_id:
            try:
                twitch.unsubscribe(subscription_id)
            except twitch.TwitchError as error:
                logger.warning("Abonnement Twitch %s non supprimé : %s", subscription_id, error)
