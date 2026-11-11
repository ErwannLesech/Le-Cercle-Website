"""
Tâche périodique du coaching, lancée dans le `lifespan` FastAPI toutes les
`COACHING_TASK_INTERVAL_SECONDS` (60 s par défaut) - aucun worker externe (cahier, section 2.2).

À chaque passage :
- séances en attente dont la garde est dépassée → `expired`, créneau libéré, session Checkout
  expirée chez Stripe (la confirmation l'emporte si elle a été payée entre-temps) ;
- rappels Discord 24 h et 1 h avant une séance confirmée, jamais deux fois (horodatage stocké),
  pas de rappel 24 h pour une réservation faite moins de 24 h avant la séance ;
- une fois par jour : purges RGPD (cahier, section 6).
"""

import logging
import time
from datetime import datetime, timedelta

import psycopg

from app.services import coaching_bookings, coaching_notify
from app.services.coaching import utcnow

logger = logging.getLogger("uvicorn.error")

PURGE_EVERY_SECONDS = 24 * 3600
_last_purge = 0.0


def run_once(conn: psycopg.Connection, now: datetime | None = None) -> None:
    now = now or utcnow()
    notices: list[coaching_bookings.Notice] = []
    for row in coaching_bookings.expire_due(conn, now):
        notices += coaching_bookings.expire_stripe_session(conn, row)
    for hours, column in ((24, "reminder_24h_sent_at"), (1, "reminder_1h_sent_at")):
        for booking_id in due_reminders(conn, hours, column, now):
            notices.append(coaching_bookings.Notice("reminder", booking_id, {"hours": hours}))
    if notices:
        coaching_notify.dispatch(coaching_notify.prepare(conn, notices))
    purge_if_due(conn, now)


def due_reminders(conn: psycopg.Connection, hours: int, column: str, now: datetime) -> list[object]:
    """Séances à rappeler maintenant ; marquées « rappel envoyé » dans la même requête."""
    assert column in ("reminder_24h_sent_at", "reminder_1h_sent_at")
    extra = ""
    if hours == 24:
        # Réservée moins de 24 h avant : pas de rappel 24 h (le rappel 1 h suffit), et pas de
        # rappel « demain » à moins de deux heures du début (tâche arrêtée un moment).
        extra = (
            "AND b.starts_at - b.created_at >= interval '24 hours' "
            "AND b.starts_at > %(now)s + interval '2 hours'"
        )
    rows = conn.execute(
        f"""
        UPDATE bookings b SET {column} = %(now)s
        WHERE b.status = 'confirmed' AND b.{column} IS NULL
          AND b.starts_at > %(now)s AND b.starts_at <= %(now)s + %(window)s {extra}
        RETURNING b.id
        """,
        {"now": now, "window": timedelta(hours=hours)},
    ).fetchall()
    conn.commit()
    return [row["id"] for row in rows]


def purge(conn: psycopg.Connection, now: datetime | None = None) -> dict[str, int]:
    """
    Purges : événements Stripe après 12 mois ; demande parentale non acceptée 30 jours après son
    expiration ; preuve d'accord 12 mois après la fin de sa validité.
    """
    now = now or utcnow()
    events = conn.execute(
        "DELETE FROM stripe_events WHERE received_at < %s RETURNING id",
        (now - timedelta(days=365),),
    ).fetchall()
    pending = conn.execute(
        "DELETE FROM parental_consents WHERE accepted_at IS NULL AND expires_at < %s RETURNING id",
        (now - timedelta(days=30),),
    ).fetchall()
    proofs = conn.execute(
        "DELETE FROM parental_consents WHERE accepted_at IS NOT NULL AND valid_until < %s "
        "RETURNING id",
        (now - timedelta(days=365),),
    ).fetchall()
    conn.commit()
    return {
        "stripe_events": len(events),
        "consents_pending": len(pending),
        "consents_proofs": len(proofs),
    }


def purge_if_due(conn: psycopg.Connection, now: datetime) -> None:
    global _last_purge
    current = time.monotonic()
    if _last_purge and current - _last_purge < PURGE_EVERY_SECONDS:
        return
    _last_purge = current
    try:
        counts = purge(conn, now)
    except psycopg.Error:
        conn.rollback()
        logger.exception("Coaching : purge impossible")
        return
    if any(counts.values()):
        logger.info("Coaching : purge RGPD %s", counts)
