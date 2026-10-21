"""
Réservations de coaching (docs/coaching.md) : création (dont séries et élèves mineurs),
annulation, actions du coach, autorisation du représentant légal, tâche de fond.

Aucun paiement à ce stade (phase 1) : une réservation est confirmée tout de suite ou à valider par
le coach (`coaches.auto_confirm`). Un élève de moins de 18 ans passe d'abord par l'accord d'un
représentant légal (`awaiting_guardian`), qui garde le créneau quelques heures.
"""

import hashlib
import logging
import secrets
from datetime import UTC, date, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

import psycopg

from app.core.config import settings
from app.models.coaching import BookingIn, SessionNoteIn
from app.services import coaching
from app.services import coaching_notifications as notify
from app.services import coaching_slots as slots

logger = logging.getLogger("uvicorn.error")

# Un accord parental vaut 12 mois pour les séances de coaching du compte.
AUTHORIZATION_VALID_DAYS = 365
# Une demande d'accord jamais utilisée est effacée au bout de 30 jours (minimisation des données).
UNUSED_AUTHORIZATION_RETENTION_DAYS = 30
COMPLETE_AFTER = timedelta(hours=24)
MAX_AGE = 100

OPEN_STATUSES = ("awaiting_guardian", "pending_coach", "awaiting_payment", "confirmed")


class BookingError(Exception):
    """Réservation refusée : `code` (stable, lu par le frontend), message et statut HTTP."""

    def __init__(self, code: str, message: str, status: int = 409) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


# --- Création ------------------------------------------------------------------------


def _student_birth_date(
    conn: psycopg.Connection, user_id: UUID, given: date | None, today: date
) -> date:
    stored = conn.execute("SELECT birth_date FROM users WHERE id = %s", (user_id,)).fetchone()
    if stored and stored["birth_date"]:
        return stored["birth_date"]  # une fois enregistrée, on ne la modifie plus depuis ici
    if given is None:
        raise BookingError(
            "birth_date_required", "Indique ta date de naissance pour réserver.", 422
        )
    if given >= today or slots.age_on(given, today) > MAX_AGE:
        raise BookingError("birth_date_invalid", "Date de naissance invalide.", 422)
    conn.execute(
        "UPDATE users SET birth_date = %s, updated_at = now() WHERE id = %s", (given, user_id)
    )
    return given


def valid_authorization(
    conn: psycopg.Connection, user_id: UUID, now: datetime
) -> dict[str, Any] | None:
    return conn.execute(
        """
        SELECT id FROM guardian_authorizations
        WHERE user_id = %s AND authorized_at IS NOT NULL AND authorized_at > %s
        ORDER BY authorized_at DESC LIMIT 1
        """,
        (user_id, now - timedelta(days=AUTHORIZATION_VALID_DAYS)),
    ).fetchone()


def create_booking(
    conn: psycopg.Connection,
    user: dict[str, Any],
    coach: dict[str, Any],
    data: BookingIn,
    *,
    now: datetime | None = None,
) -> dict[str, Any]:
    """
    Réserve `data.offer_id` à `data.starts_at` (et ses séances suivantes pour une série).
    Renvoie `{"bookings": [...], "guardian_email_sent": bool | None}`.
    """
    now = now or datetime.now(UTC)
    if coach["status"] != "active":
        raise BookingError("coach_unavailable", "Ce coach n'accepte pas de réservation.", 404)
    if coach["user_id"] == user["id"]:
        raise BookingError("own_coach", "Tu ne peux pas réserver ta propre séance.", 403)
    offer = coaching.get_offer(conn, coach["id"], data.offer_id)
    if offer is None or not offer["is_active"]:
        raise BookingError("offer_not_found", "Offre introuvable.", 404)
    if offer["price_cents"] > 0 and not coaching.PAYMENTS_AVAILABLE:
        raise BookingError("payments_unavailable", "Le paiement n'est pas encore ouvert.")

    values = coaching.get_settings(conn)
    birth = _student_birth_date(conn, user["id"], data.birth_date, now.date())
    if slots.age_on(birth, now.date()) < values["min_age"]:
        conn.commit()  # la date de naissance saisie reste enregistrée
        raise BookingError(
            "too_young", f"Le coaching est réservé aux {values['min_age']} ans et plus.", 403
        )
    authorization = None
    if slots.is_minor(birth, now.date()):
        authorization = valid_authorization(conn, user["id"], now)
        if authorization is None and not (data.guardian_name and data.guardian_email):
            conn.commit()
            raise BookingError(
                "guardian_required",
                "Moins de 18 ans : indique le nom et l'e-mail d'un représentant légal.",
                422,
            )

    active = conn.execute(
        """
        SELECT count(*) AS n FROM bookings b
        JOIN booking_participants p ON p.booking_id = b.id
        WHERE p.user_id = %s AND b.ends_at > %s
          AND b.status IN ('awaiting_guardian', 'pending_coach', 'awaiting_payment', 'confirmed')
        """,
        (user["id"], now),
    ).fetchone()
    assert active is not None
    if active["n"] + offer["series_size"] > values["max_active_bookings"]:
        conn.commit()
        raise BookingError(
            "too_many_bookings",
            f"Tu as déjà {active['n']} séance(s) à venir : la limite est de "
            f"{values['max_active_bookings']}.",
        )

    tz = ZoneInfo(coach["timezone"])
    duration = timedelta(minutes=offer["duration_minutes"])
    starts = slots.series_starts(
        data.starts_at, tz, offer["series_size"], offer["series_interval_days"]
    )
    if starts[0] < now + timedelta(hours=values["min_notice_hours"]):
        conn.commit()
        raise BookingError("too_soon", "Ce créneau est trop proche pour être réservé.")
    if starts[0] > coaching.horizon(values, now):
        conn.commit()
        raise BookingError("too_far", "Ce créneau est trop lointain pour être réservé.")

    # Verrou sur le coach : deux réservations simultanées du même créneau passent l'une après
    # l'autre, la seconde voit le créneau pris.
    conn.execute("SELECT id FROM coaches WHERE id = %s FOR UPDATE", (coach["id"],))
    # La disponibilité est lue depuis la veille : la grille des créneaux part du début RÉEL de la
    # fenêtre libre, pas de l'instant demandé (sinon n'importe quelle minute serait acceptée).
    windows = coaching.free_windows(
        conn, coach, starts[0] - timedelta(days=1), starts[-1] + duration
    )
    offered = coaching.offer_slots(
        offer, coach, windows, values, now, starts[0], starts[0] + timedelta(minutes=1)
    )
    if starts[0] not in offered:
        conn.rollback()
        raise BookingError("slot_unavailable", "Ce créneau n'est plus disponible.")
    clash = conn.execute(
        """
        SELECT 1 FROM bookings b JOIN booking_participants p ON p.booking_id = b.id
        WHERE p.user_id = %s AND b.starts_at < %s AND b.ends_at > %s
          AND b.status IN ('pending_coach', 'confirmed')
        LIMIT 1
        """,
        (user["id"], starts[-1] + duration, starts[0]),
    ).fetchone()
    if clash:
        conn.rollback()
        raise BookingError("student_busy", "Tu as déjà une séance à ce moment-là.")

    new_authorization_id: UUID | None = None
    token: str | None = None
    held_until: datetime | None = None
    if slots.is_minor(birth, now.date()):
        if authorization is None:
            token = secrets.token_urlsafe(32)
            held_until = now + timedelta(hours=values["guardian_hold_hours"])
            created = conn.execute(
                """
                INSERT INTO guardian_authorizations (user_id, guardian_name, guardian_email,
                                                     token_hash, expires_at)
                VALUES (%s, %s, %s, %s, %s) RETURNING id
                """,
                (user["id"], data.guardian_name, data.guardian_email, _hash(token), held_until),
            ).fetchone()
            assert created is not None
            new_authorization_id = created["id"]
            status = "awaiting_guardian"
        else:
            new_authorization_id = authorization["id"]
            status = "confirmed" if coach["auto_confirm"] else "pending_coach"
    else:
        status = "confirmed" if coach["auto_confirm"] else "pending_coach"

    commission = slots.commission_cents(offer["price_cents"], values["commission_bp"])
    series_id = uuid4() if offer["series_size"] > 1 else None
    ids: list[UUID] = []
    for index, begin in enumerate(starts):
        row = conn.execute(
            """
            INSERT INTO bookings (offer_id, coach_id, series_id, series_index, starts_at, ends_at,
                                  status, held_until, price_cents, commission_bp,
                                  commission_cents, coach_net_cents, meeting_url,
                                  reminded_24h_at, reminded_1h_at)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
                    CASE WHEN %s < %s THEN now() END, CASE WHEN %s < %s THEN now() END)
            RETURNING id
            """,
            (
                offer["id"], coach["id"], series_id, index, begin, begin + duration, status,
                held_until, offer["price_cents"], values["commission_bp"], commission,
                offer["price_cents"] - commission, coach["meeting_url"],
                begin, now + timedelta(hours=24), begin, now + timedelta(hours=1),
            ),
        ).fetchone()  # fmt: skip
        assert row is not None
        ids.append(row["id"])
        conn.execute(
            "INSERT INTO booking_participants (booking_id, user_id, guardian_authorization_id, note) "
            "VALUES (%s, %s, %s, %s)",
            (row["id"], user["id"], new_authorization_id, data.note),
        )
    conn.commit()

    bookings = [
        b for b in (get_for_student(conn, user["id"], booking_id) for booking_id in ids) if b
    ]
    email_sent: bool | None = None
    if token is not None:
        email_sent = notify.send_guardian_request(
            data.guardian_email or "",
            data.guardian_name or "",
            user["display_name"],
            token,
            [
                {
                    "coach_name": b["coach_name"],
                    "offer_title": b["offer_title"],
                    "starts_at": b["starts_at"],
                }
                for b in bookings
            ],
        )
    elif bookings:
        notify.booking_requested(coach, bookings[0], user["display_name"])
        if status == "confirmed":
            notify.booking_confirmed(user["discord_id"], bookings[0])
    return {"bookings": bookings, "guardian_email_sent": email_sent}


# --- Lecture -------------------------------------------------------------------------

SELECT_BOOKING = """
    SELECT b.id, b.series_id, b.series_index, b.starts_at, b.ends_at, b.status, b.held_until,
           b.price_cents, b.commission_bp, b.commission_cents, b.coach_net_cents, b.meeting_url,
           b.cancelled_by, b.cancel_reason, b.created_at,
           o.id AS offer_id, o.title AS offer_title, o.title_en AS offer_title_en,
           o.duration_minutes,
           c.id AS coach_id, c.slug AS coach_slug, c.display_name AS coach_name,
           c.photo_url AS coach_photo_url, c.timezone AS coach_timezone,
           cu.discord_id AS coach_discord_id,
           p.user_id AS student_id, p.note AS student_note,
           su.display_name AS student_name, su.avatar_url AS student_avatar_url,
           su.discord_id AS student_discord_id,
           n.content AS session_note, n.shared_with_student AS session_note_shared
    FROM bookings b
    JOIN coach_offers o ON o.id = b.offer_id
    JOIN coaches c ON c.id = b.coach_id
    JOIN users cu ON cu.id = c.user_id
    JOIN booking_participants p ON p.booking_id = b.id
    JOIN users su ON su.id = p.user_id
    LEFT JOIN session_notes n ON n.booking_id = b.id
"""


def get_for_student(
    conn: psycopg.Connection, user_id: UUID, booking_id: UUID
) -> dict[str, Any] | None:
    return conn.execute(
        f"{SELECT_BOOKING} WHERE b.id = %s AND p.user_id = %s", (booking_id, user_id)
    ).fetchone()


def get_booking(conn: psycopg.Connection, booking_id: UUID) -> dict[str, Any] | None:
    return conn.execute(f"{SELECT_BOOKING} WHERE b.id = %s", (booking_id,)).fetchone()


def list_for_student(conn: psycopg.Connection, user_id: UUID) -> list[dict[str, Any]]:
    return conn.execute(
        f"{SELECT_BOOKING} WHERE p.user_id = %s ORDER BY b.starts_at DESC, b.id", (user_id,)
    ).fetchall()


def list_for_coach(conn: psycopg.Connection, coach_id: UUID) -> list[dict[str, Any]]:
    return conn.execute(
        f"{SELECT_BOOKING} WHERE b.coach_id = %s ORDER BY b.starts_at DESC, b.id", (coach_id,)
    ).fetchall()


def list_admin(conn: psycopg.Connection, limit: int = 200) -> list[dict[str, Any]]:
    return conn.execute(
        f"{SELECT_BOOKING} ORDER BY b.starts_at DESC, b.id LIMIT %s", (limit,)
    ).fetchall()


# --- Annulation et actions du coach --------------------------------------------------


def _set_status(
    conn: psycopg.Connection,
    booking_id: UUID,
    status: str,
    *,
    expected: tuple[str, ...],
    cancelled_by: str | None = None,
    reason: str | None = None,
) -> bool:
    row = conn.execute(
        """
        UPDATE bookings SET status = %s, cancelled_by = COALESCE(%s, cancelled_by),
               cancel_reason = COALESCE(%s, cancel_reason), held_until = NULL, updated_at = now()
        WHERE id = %s AND status = ANY(%s) RETURNING id
        """,
        (status, cancelled_by, reason, booking_id, list(expected)),
    ).fetchone()
    conn.commit()
    return row is not None


def cancel(
    conn: psycopg.Connection,
    booking: dict[str, Any],
    by: str,
    reason: str | None,
    *,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Annule une séance à venir (élève, coach ou administration). Gratuit : aucun remboursement."""
    now = now or datetime.now(UTC)
    if booking["starts_at"] <= now:
        raise BookingError("already_started", "Cette séance a déjà commencé.")
    if not _set_status(
        conn, booking["id"], "cancelled", expected=OPEN_STATUSES, cancelled_by=by, reason=reason
    ):
        raise BookingError("not_cancellable", "Cette séance ne peut plus être annulée.")
    updated = get_booking(conn, booking["id"])
    assert updated is not None
    if by != "student":
        notify.booking_cancelled(
            updated["student_discord_id"],
            updated,
            by="par " + {"coach": "le coach", "admin": "Le Cercle"}.get(by, "le système"),
            other=updated["coach_name"],
        )
    if by != "coach":
        notify.booking_cancelled(
            updated["coach_discord_id"],
            updated,
            by="par " + ("l'élève" if by == "student" else "Le Cercle"),
            other=updated["student_name"],
        )
    return updated


def coach_confirm(conn: psycopg.Connection, booking: dict[str, Any]) -> dict[str, Any]:
    if not _set_status(conn, booking["id"], "confirmed", expected=("pending_coach",)):
        raise BookingError("not_pending", "Cette séance n'est pas en attente de confirmation.")
    updated = get_booking(conn, booking["id"])
    assert updated is not None
    notify.booking_confirmed(updated["student_discord_id"], updated)
    return updated


def coach_decline(
    conn: psycopg.Connection, booking: dict[str, Any], reason: str | None
) -> dict[str, Any]:
    if not _set_status(
        conn,
        booking["id"],
        "cancelled",
        expected=("pending_coach",),
        cancelled_by="coach",
        reason=reason,
    ):
        raise BookingError("not_pending", "Cette séance n'est pas en attente de confirmation.")
    updated = get_booking(conn, booking["id"])
    assert updated is not None
    notify.booking_cancelled(
        updated["student_discord_id"], updated, by="par le coach", other=updated["coach_name"]
    )
    return updated


def coach_close(
    conn: psycopg.Connection, booking: dict[str, Any], outcome: str, *, now: datetime | None = None
) -> dict[str, Any]:
    """Séance passée : `completed` ou `no_show` (l'élève ne s'est pas présenté)."""
    now = now or datetime.now(UTC)
    if booking["ends_at"] > now:
        raise BookingError("not_finished", "La séance n'est pas encore terminée.")
    if not _set_status(
        conn, booking["id"], outcome, expected=("confirmed", "completed", "no_show")
    ):
        raise BookingError("not_confirmed", "Seule une séance confirmée peut être clôturée.")
    updated = get_booking(conn, booking["id"])
    assert updated is not None
    return updated


def save_note(
    conn: psycopg.Connection, booking: dict[str, Any], author_id: UUID, data: SessionNoteIn
) -> dict[str, Any]:
    conn.execute(
        """
        INSERT INTO session_notes (booking_id, author_user_id, content, shared_with_student)
        VALUES (%s, %s, %s, %s)
        ON CONFLICT (booking_id) DO UPDATE
            SET content = EXCLUDED.content, shared_with_student = EXCLUDED.shared_with_student,
                author_user_id = EXCLUDED.author_user_id, updated_at = now()
        """,
        (booking["id"], author_id, data.content, data.shared_with_student),
    )
    conn.commit()
    updated = get_booking(conn, booking["id"])
    assert updated is not None
    return updated


# --- Autorisation du représentant légal ----------------------------------------------


def _authorization_by_token(conn: psycopg.Connection, token: str) -> dict[str, Any] | None:
    return conn.execute(
        """
        SELECT a.id, a.user_id, a.guardian_name, a.expires_at, a.authorized_at,
               u.display_name AS student_name
        FROM guardian_authorizations a JOIN users u ON u.id = a.user_id
        WHERE a.token_hash = %s
        """,
        (_hash(token),),
    ).fetchone()


def _pending_sessions(
    conn: psycopg.Connection, authorization: dict[str, Any]
) -> list[dict[str, Any]]:
    rows = conn.execute(
        f"""
        {SELECT_BOOKING}
        WHERE p.guardian_authorization_id = %s AND b.starts_at > now()
          AND b.status IN ('awaiting_guardian', 'pending_coach', 'confirmed')
        ORDER BY b.starts_at
        """,
        (authorization["id"],),
    ).fetchall()
    return [
        {
            "coach_name": r["coach_name"],
            "offer_title": r["offer_title"],
            "starts_at": r["starts_at"],
        }
        for r in rows
    ]


def guardian_info(
    conn: psycopg.Connection, token: str, *, now: datetime | None = None
) -> dict[str, Any] | None:
    """Ce que voit le représentant légal, ou None (lien inconnu). Lève `BookingError` si expiré."""
    now = now or datetime.now(UTC)
    authorization = _authorization_by_token(conn, token)
    if authorization is None:
        return None
    if authorization["authorized_at"] is None and authorization["expires_at"] <= now:
        raise BookingError(
            "expired", "Ce lien a expiré : l'élève doit refaire sa réservation.", 410
        )
    return {
        "student_name": authorization["student_name"],
        "guardian_name": authorization["guardian_name"],
        "expires_at": authorization["expires_at"],
        "already_authorized": authorization["authorized_at"] is not None,
        "sessions": _pending_sessions(conn, authorization),
    }


def guardian_authorize(
    conn: psycopg.Connection, token: str, *, now: datetime | None = None
) -> dict[str, Any] | None:
    """Enregistre l'accord et libère les séances de l'élève mises de côté. Idempotent."""
    now = now or datetime.now(UTC)
    info = guardian_info(conn, token, now=now)
    if info is None:
        return None
    authorization = _authorization_by_token(conn, token)
    assert authorization is not None
    if authorization["authorized_at"] is None:
        conn.execute(
            "UPDATE guardian_authorizations SET authorized_at = %s, terms_version = %s WHERE id = %s",
            (now, settings.terms_version, authorization["id"]),
        )
        confirmed = conn.execute(
            """
            UPDATE bookings b
            SET status = CASE WHEN c.auto_confirm THEN 'confirmed' ELSE 'pending_coach' END,
                held_until = NULL, updated_at = now()
            FROM coaches c, booking_participants p
            WHERE c.id = b.coach_id AND p.booking_id = b.id
              AND p.guardian_authorization_id = %s
              AND b.status = 'awaiting_guardian' AND b.held_until > %s
            RETURNING b.id
            """,
            (authorization["id"], now),
        ).fetchall()
        conn.commit()
        for row in confirmed:
            booking = get_booking(conn, row["id"])
            if booking:
                notify.booking_requested(
                    {"discord_id": booking["coach_discord_id"]}, booking, booking["student_name"]
                )
                if booking["status"] == "confirmed":
                    notify.booking_confirmed(booking["student_discord_id"], booking)
    return guardian_info(conn, token, now=now)


# --- Tâche de fond -------------------------------------------------------------------


def housekeeping(conn: psycopg.Connection, *, now: datetime | None = None) -> dict[str, int]:
    """
    Libère les créneaux en attente expirés, clôture les séances passées, purge les demandes
    d'accord jamais utilisées et envoie les rappels. Appelée toutes les quelques minutes.
    """
    now = now or datetime.now(UTC)
    expired = conn.execute(
        """
        UPDATE bookings SET status = 'cancelled', cancelled_by = 'system',
               cancel_reason = 'expired', held_until = NULL, updated_at = now()
        WHERE status IN ('awaiting_guardian', 'awaiting_payment') AND held_until <= %s
        RETURNING id
        """,
        (now,),
    ).fetchall()
    completed = conn.execute(
        "UPDATE bookings SET status = 'completed', updated_at = now() "
        "WHERE status = 'confirmed' AND ends_at <= %s RETURNING id",
        (now - COMPLETE_AFTER,),
    ).fetchall()
    purged = conn.execute(
        "DELETE FROM guardian_authorizations WHERE authorized_at IS NULL AND expires_at <= %s "
        "RETURNING id",
        (now - timedelta(days=UNUSED_AUTHORIZATION_RETENTION_DAYS),),
    ).fetchall()
    conn.commit()
    reminders = 0
    for column, horizon_hours, soon in (
        ("reminded_24h_at", 24, False),
        ("reminded_1h_at", 1, True),
    ):
        due = conn.execute(
            f"""
            UPDATE bookings SET {column} = now()
            WHERE status = 'confirmed' AND {column} IS NULL AND starts_at > %s AND starts_at <= %s
            RETURNING id
            """,
            (now, now + timedelta(hours=horizon_hours)),
        ).fetchall()
        conn.commit()
        for row in due:
            booking = get_booking(conn, row["id"])
            if booking is None:
                continue
            notify.reminder(
                booking["student_discord_id"], booking, other=booking["coach_name"], soon=soon
            )
            notify.reminder(
                booking["coach_discord_id"], booking, other=booking["student_name"], soon=soon
            )
            reminders += 1
    return {
        "expired": len(expired),
        "completed": len(completed),
        "purged": len(purged),
        "reminders": reminders,
    }
