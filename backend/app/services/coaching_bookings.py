"""
Réservations, paiements Stripe Checkout, remboursements et clôture des séances (cahier des
charges, sections 5.3 à 5.8 et 7).

Principes :
- la réservation est UNE transaction : verrou sur la ligne du coach (`SELECT … FOR UPDATE`) puis
  sur le compte de l'élève, revérification de tout (créneau, chevauchements, plafond), écriture,
  validation ; la session Checkout n'est créée qu'APRÈS (un appel réseau ne tient jamais un
  verrou) ;
- une séance passe à `confirmed` par le premier arrivé du webhook `checkout.session.completed`
  ou du retour sur `success_url` (relecture de la session) : traitement idempotent, la présence
  d'une ligne `payments` fait foi ;
- un remboursement est d'abord écrit (`refunds`, en attente), validé, puis demandé à Stripe avec
  `Idempotency-Key: refund-<id>` : un nouvel essai ne rembourse jamais deux fois ;
- les notifications (Discord, e-mail) sont renvoyées à l'appelant sous forme de `Notice` et
  envoyées APRÈS validation : un échec d'envoi ne fait jamais échouer l'action.
"""

import hashlib
import logging
import secrets
from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Any
from uuid import UUID

import psycopg

from app.core.config import settings as app_settings
from app.services import coaching, coaching_audit
from app.services import coaching_stripe_api as stripe
from app.services.coaching import BLOCKING_SQL, CoachingError, utcnow
from app.services.coaching_rules import (
    MIN_AGE,
    PAID_STATUSES,
    PENDING_STATUSES,
    age_on,
    compute_amounts,
    is_valid_start,
    prorated_commission,
    zone,
)

logger = logging.getLogger("uvicorn.error")

# Durée d'une session Checkout : 30 min (minimum de Stripe) et une marge pour la latence.
CHECKOUT_LIFETIME = timedelta(minutes=30, seconds=60)
PARENT_CONSENT_MONTHS = 12
# L'élève peut signaler l'absence du coach jusqu'à 7 jours après le début de la séance.
NO_SHOW_REPORT_DAYS = 7
# Alerte « annulations répétées » : à partir de ce nombre sur 30 jours glissants.
REPEATED_CANCELLATIONS = 3

BOOKING_COLUMNS = (
    "id, coach_id, offer_id, student_id, payer_kind, starts_at, ends_at, blocked_until, status, "
    "hold_expires_at, price_cents, commission_bps, commission_cents, coach_net_cents, "
    "student_note, refundable_until, checkout_session_id, checkout_attempts, "
    "accepted_terms_version, accepted_at, lol_account_declared, no_account_sharing_ack, "
    "withdrawal_ack, non_refundable_ack, cancelled_by, cancel_reason, cancelled_at, "
    "confirmed_at, closed_at, coach_report, no_show_reported_at, reminder_24h_sent_at, "
    "reminder_1h_sent_at, created_at, updated_at"
)


@dataclass
class Notice:
    """Notification à envoyer après validation (cf. coaching_notify.dispatch)."""

    kind: str
    booking_id: UUID
    data: dict[str, Any] = field(default_factory=dict)


@dataclass
class BookingRequest:
    offer_id: UUID
    starts_at: datetime
    note: str | None = None
    participants: list[str] = field(default_factory=list)
    accept_terms: bool = False
    no_account_sharing: bool = False
    lol_account: bool = False
    withdrawal_ack: bool = False
    non_refundable_ack: bool = False
    birth_date: date | None = None
    parent_email: str | None = None


@dataclass
class BookingResult:
    booking: dict[str, Any]
    checkout_url: str | None = None
    notices: list[Notice] = field(default_factory=list)


def get_booking(conn: psycopg.Connection, booking_id: UUID | str) -> dict[str, Any] | None:
    return conn.execute(
        f"SELECT {BOOKING_COLUMNS} FROM bookings WHERE id = %s", (booking_id,)
    ).fetchone()


def _lock_booking(conn: psycopg.Connection, booking_id: UUID | str) -> dict[str, Any] | None:
    return conn.execute(
        f"SELECT {BOOKING_COLUMNS} FROM bookings WHERE id = %s FOR UPDATE", (booking_id,)
    ).fetchone()


def new_token() -> str:
    """Jeton du lien envoyé au représentant légal : 32 octets aléatoires."""
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def hash_ip(ip: str | None) -> str | None:
    """Empreinte de l'adresse IP (preuve de l'accord parental), salée par la clé du site."""
    if not ip:
        return None
    return hashlib.sha256(f"{app_settings.secret_key}:{ip}".encode()).hexdigest()


# --- Élève : date de naissance et accord parental ------------------------------------------


def get_birth_date(conn: psycopg.Connection, user_id: UUID | str) -> date | None:
    row = conn.execute(
        "SELECT birth_date FROM student_profiles WHERE user_id = %s", (user_id,)
    ).fetchone()
    return row["birth_date"] if row else None


def valid_consent(
    conn: psycopg.Connection, student_id: UUID | str, now: datetime
) -> dict[str, Any] | None:
    """Accord parental encore valable pour ce compte (12 mois après l'acceptation)."""
    return conn.execute(
        """
        SELECT id, parent_email, accepted_at, valid_until FROM parental_consents
        WHERE student_id = %s AND accepted_at IS NOT NULL AND valid_until > %s
        ORDER BY valid_until DESC LIMIT 1
        """,
        (student_id, now),
    ).fetchone()


def mask_email(email: str) -> str:
    local, _, domain = email.partition("@")
    return f"{local[:1]}{'•' * max(len(local) - 1, 2)}@{domain}"


# --- Réservation (section 7.3) -------------------------------------------------------------


def _check_request(
    conn: psycopg.Connection,
    user: Mapping[str, Any],
    coach: Mapping[str, Any],
    offer: Mapping[str, Any] | None,
    req: BookingRequest,
    cfg: Mapping[str, Any],
    now: datetime,
) -> Mapping[str, Any]:
    if str(coach["user_id"]) == str(user["id"]) and not app_settings.coaching_self_booking_allowed:
        raise CoachingError(
            "Tu ne peux pas réserver une séance chez toi.", code="self_booking", status=403
        )
    if coach["status"] == "suspended":
        raise CoachingError(
            "Ce coach ne prend pas de réservation pour le moment.",
            code="coach_suspended",
            status=409,
        )
    if not coaching.is_bookable(coach):
        raise CoachingError(
            "Ce coach n'est pas encore prêt à encaisser.", code="coach_not_ready", status=409
        )
    if offer is None or offer["coach_id"] != coach["id"] or not offer["active"]:
        raise CoachingError(
            "Cette offre n'est plus disponible.", code="offer_unavailable", status=409
        )
    coaching.check_price(cfg, offer["price_cents"])
    others = [name.strip() for name in req.participants if name.strip()]
    if len(others) > offer["max_participants"] - 1:
        raise CoachingError("Trop de participants pour cette offre.", code="too_many_participants")
    if not (req.accept_terms and req.no_account_sharing and req.lol_account and req.withdrawal_ack):
        raise CoachingError("Coche les cases obligatoires.", code="acks_required")
    if (
        req.starts_at - now < timedelta(hours=cfg["refund_deadline_hours"])
        and not req.non_refundable_ack
    ):
        raise CoachingError(
            "Cette séance commence bientôt : confirme qu'elle n'est pas remboursable.",
            code="non_refundable_ack_required",
        )
    return offer


def _student_age(
    conn: psycopg.Connection, user: Mapping[str, Any], req: BookingRequest, coach_tz: str
) -> tuple[int, date]:
    """Âge de l'élève à la date de la séance ; enregistre la date de naissance si nouvelle."""
    birth = get_birth_date(conn, user["id"])
    if birth is None:
        if req.birth_date is None:
            raise CoachingError("Indique ta date de naissance.", code="birth_date_required")
        birth = req.birth_date
    session_day = req.starts_at.astimezone(zone(coach_tz)).date()
    age = age_on(birth, session_day)
    if age < MIN_AGE or birth > session_day:
        # Moins de 13 ans : rien n'est conservé.
        raise CoachingError(
            "Le coaching est réservé aux personnes de 13 ans et plus.", code="too_young", status=403
        )
    # Enregistrée dès la première saisie, même si la réservation échoue ensuite (e-mail du
    # représentant manquant, créneau pris…) : une nouvelle tentative ne peut plus en changer.
    conn.execute(
        "INSERT INTO student_profiles (user_id, birth_date) VALUES (%s, %s) "
        "ON CONFLICT (user_id) DO NOTHING",
        (user["id"], birth),
    )
    conn.commit()
    return age, birth


def create_booking(
    conn: psycopg.Connection,
    user: Mapping[str, Any],
    coach_slug: str,
    req: BookingRequest,
    *,
    base_url: str,
    now: datetime | None = None,
) -> BookingResult:
    now = now or utcnow()
    cfg = coaching.get_settings(conn)
    coach = coaching.get_by_slug(conn, coach_slug)
    if coach is None or coach["status"] in ("draft", "pending"):
        raise CoachingError("Coach introuvable.", code="not_found", status=404)
    offer = _check_request(conn, user, coach, coaching.get_offer(conn, req.offer_id), req, cfg, now)
    age, _birth = _student_age(conn, user, req, coach["timezone"])
    minor = age < 18
    consent = valid_consent(conn, user["id"], now) if minor else None
    parent_email = consent["parent_email"] if consent else (req.parent_email or "").strip().lower()
    if minor and not parent_email:
        raise CoachingError(
            "Tu as moins de 18 ans : indique l'e-mail de ton représentant légal.",
            code="parent_email_required",
        )

    duration = timedelta(minutes=offer["duration_minutes"])
    starts_at = req.starts_at
    ends_at = starts_at + duration
    blocked_until = ends_at + timedelta(minutes=coach["buffer_minutes"])

    # Verrous : coach puis élève (toujours dans cet ordre, aucun interblocage possible).
    conn.execute("SELECT id FROM coaches WHERE id = %s FOR UPDATE", (coach["id"],))
    conn.execute("SELECT id FROM users WHERE id = %s FOR UPDATE", (user["id"],))
    availability = coaching.load_availability(conn, coach, now)
    busy = coaching.busy_bookings(
        conn,
        coach["id"],
        starts_at - timedelta(hours=10),
        blocked_until + timedelta(hours=10),
        now=now,
    )
    window = coaching.booking_window(cfg, now)
    if not is_valid_start(
        availability,
        starts_at,
        offer["duration_minutes"],
        coach["buffer_minutes"],
        [(b.starts_at, b.blocked_until) for b in busy],
        window,
    ):
        conn.rollback()
        raise CoachingError(
            "Ce créneau vient d'être pris ou n'est plus disponible.", code="slot_taken", status=409
        )
    overlap = conn.execute(
        f"""
        SELECT 1 FROM bookings b WHERE b.student_id = %(student)s AND {BLOCKING_SQL}
          AND b.starts_at < %(end)s AND b.ends_at > %(start)s LIMIT 1
        """,
        {"student": user["id"], "now": now, "start": starts_at, "end": ends_at},
    ).fetchone()
    if overlap:
        conn.rollback()
        raise CoachingError(
            "Tu as déjà une séance sur ce créneau.", code="student_overlap", status=409
        )
    upcoming = conn.execute(
        f"""
        SELECT count(*) AS n FROM bookings b
        WHERE b.student_id = %(student)s AND {BLOCKING_SQL} AND b.starts_at > %(now)s
        """,
        {"student": user["id"], "now": now},
    ).fetchone()
    if upcoming and upcoming["n"] >= cfg["max_upcoming_per_student"]:
        conn.rollback()
        raise CoachingError(
            f"Tu as déjà {cfg['max_upcoming_per_student']} séances à venir : c'est le maximum.",
            code="too_many_upcoming",
            status=409,
        )

    commission, net = compute_amounts(offer["price_cents"], cfg["commission_bps"])
    if minor:
        status = "pending_payment" if consent else "pending_parent"
        hold = now + timedelta(hours=cfg["parent_hold_hours"])
    else:
        status = "pending_payment"
        hold = now + timedelta(minutes=cfg["hold_minutes"])
    booking = conn.execute(
        f"""
        INSERT INTO bookings (
            coach_id, offer_id, student_id, payer_kind, starts_at, ends_at, blocked_until, status,
            hold_expires_at, price_cents, commission_bps, commission_cents, coach_net_cents,
            student_note, refundable_until, accepted_terms_version, accepted_at,
            lol_account_declared, no_account_sharing_ack, withdrawal_ack, non_refundable_ack)
        VALUES (%(coach)s, %(offer)s, %(student)s, %(payer)s, %(start)s, %(end)s, %(blocked)s,
                %(status)s, %(hold)s, %(price)s, %(bps)s, %(commission)s, %(net)s, %(note)s,
                %(refundable)s, %(terms)s, %(now)s, %(lol)s, %(sharing)s, %(withdrawal)s,
                %(non_refundable)s)
        RETURNING {BOOKING_COLUMNS}
        """,
        {
            "coach": coach["id"],
            "offer": offer["id"],
            "student": user["id"],
            "payer": "parent" if minor else "student",
            "start": starts_at,
            "end": ends_at,
            "blocked": blocked_until,
            "status": status,
            "hold": hold,
            "price": offer["price_cents"],
            "bps": cfg["commission_bps"],
            "commission": commission,
            "net": net,
            "note": (req.note or "").strip()[:1000] or None,
            "refundable": starts_at - timedelta(hours=cfg["refund_deadline_hours"]),
            "terms": app_settings.terms_version,
            "now": now,
            "lol": req.lol_account,
            "sharing": req.no_account_sharing,
            "withdrawal": req.withdrawal_ack,
            "non_refundable": req.non_refundable_ack,
        },
    ).fetchone()
    assert booking is not None
    for name in [n.strip()[:64] for n in req.participants if n.strip()]:
        conn.execute(
            "INSERT INTO booking_participants (booking_id, display_name) VALUES (%s, %s)",
            (booking["id"], name),
        )
    notices: list[Notice] = []
    if minor:
        token = new_token()
        conn.execute(
            """
            INSERT INTO parental_consents (student_id, booking_id, parent_email, token_hash,
                                           expires_at)
            VALUES (%s, %s, %s, %s, %s)
            """,
            (user["id"], booking["id"], parent_email, hash_token(token), hold),
        )
        notices.append(
            Notice(
                "parent_request",
                booking["id"],
                {"token": token, "email": parent_email, "consent_valid": consent is not None},
            )
        )
    conn.commit()

    if minor:
        return BookingResult(booking=booking, notices=notices)
    try:
        url = open_checkout(
            conn,
            booking["id"],
            success_url=f"{base_url}/coaching/reservation/{booking['id']}"
            "?session_id={CHECKOUT_SESSION_ID}",
            cancel_url=f"{base_url}/coaching/{coach['slug']}?annule={booking['id']}",
            now=now,
        )
    except stripe.StripeError as error:
        _expire(conn, booking["id"], reason=f"Stripe : {error}"[:500])
        conn.commit()
        logger.warning("Coaching : session de paiement impossible (%s) : %s", booking["id"], error)
        raise CoachingError(
            "Le paiement n'a pas pu être préparé. Réessaie dans quelques minutes.",
            code="payment_unavailable",
            status=502,
        ) from error
    booking = get_booking(conn, booking["id"]) or booking
    return BookingResult(booking=booking, checkout_url=url)


def checkout_params(
    booking: Mapping[str, Any],
    offer: Mapping[str, Any],
    coach: Mapping[str, Any],
    *,
    success_url: str,
    cancel_url: str,
    now: datetime,
) -> dict[str, Any]:
    """Paramètres exacts de la session Checkout (cahier, section 5.4)."""
    local = booking["starts_at"].astimezone(zone(coach["timezone"]))
    booking_id = str(booking["id"])
    return {
        "mode": "payment",
        "line_items": [
            {
                "quantity": 1,
                "price_data": {
                    "currency": "eur",
                    "unit_amount": booking["price_cents"],
                    "product_data": {
                        "name": f"{offer['title']} - {coach['display_name']} - "
                        f"{local:%d/%m/%Y %H:%M}",
                    },
                },
            }
        ],
        "payment_intent_data": {
            "application_fee_amount": booking["commission_cents"],
            "metadata": {"booking_id": booking_id},
        },
        "metadata": {"booking_id": booking_id},
        "client_reference_id": booking_id,
        "expires_at": int((now + CHECKOUT_LIFETIME).timestamp()),
        "success_url": success_url,
        "cancel_url": cancel_url,
        "locale": "auto",
    }


def open_checkout(
    conn: psycopg.Connection,
    booking_id: UUID | str,
    *,
    success_url: str,
    cancel_url: str,
    now: datetime | None = None,
) -> str:
    """
    Ouvre une nouvelle session Checkout sur le compte du coach (paiement direct) et renvoie
    son adresse. Clé d'idempotence `booking-<id>-checkout-<n>` (n = numéro de la session).
    """
    now = now or utcnow()
    booking = _lock_booking(conn, booking_id)
    if booking is None:
        raise CoachingError("Séance introuvable.", status=404)
    if booking["status"] != "pending_payment" or (
        booking["hold_expires_at"] and booking["hold_expires_at"] <= now
    ):
        conn.rollback()
        raise CoachingError(
            "Cette réservation n'attend plus de paiement.", code="not_payable", status=409
        )
    coach = coaching.get_coach(conn, booking["coach_id"])
    offer = coaching.get_offer(conn, booking["offer_id"])
    assert coach is not None and offer is not None
    if not coach["stripe_account_id"] or not coaching.is_bookable(coach):
        conn.rollback()
        raise CoachingError(
            "Ce coach n'est pas prêt à encaisser.", code="coach_not_ready", status=409
        )
    previous = booking["checkout_session_id"]
    attempt = booking["checkout_attempts"] + 1
    conn.execute(
        "UPDATE bookings SET checkout_attempts = %s, updated_at = now() WHERE id = %s",
        (attempt, booking["id"]),
    )
    conn.commit()
    if previous:  # l'ancienne session ne doit plus pouvoir être payée
        try:
            stripe.expire_checkout_session(previous, account=coach["stripe_account_id"])
        except stripe.StripeError:
            pass
    session = stripe.create_checkout_session(
        checkout_params(
            booking, offer, coach, success_url=success_url, cancel_url=cancel_url, now=now
        ),
        account=coach["stripe_account_id"],
        idempotency_key=f"booking-{booking['id']}-checkout-{attempt}",
    )
    conn.execute(
        "UPDATE bookings SET checkout_session_id = %s, updated_at = now() WHERE id = %s",
        (session["id"], booking["id"]),
    )
    conn.commit()
    url = session.get("url")
    if not isinstance(url, str):
        raise stripe.StripeError("Session Stripe sans adresse de paiement")
    return url


def _expire(conn: psycopg.Connection, booking_id: UUID | str, *, reason: str | None = None) -> None:
    conn.execute(
        """
        UPDATE bookings SET status = 'expired', cancelled_by = 'system', cancelled_at = now(),
               cancel_reason = COALESCE(%s, cancel_reason), updated_at = now()
        WHERE id = %s AND status IN ('pending_payment', 'pending_parent')
        """,
        (reason, booking_id),
    )


# --- Confirmation (section 5.5) ------------------------------------------------------------


def _session_ids(session: Mapping[str, Any]) -> tuple[str | None, str | None, str | None]:
    """(payment_intent, charge, commission) d'une session, développée ou non."""
    intent = session.get("payment_intent")
    if isinstance(intent, Mapping):
        charge = intent.get("latest_charge")
        if isinstance(charge, Mapping):
            fee = charge.get("application_fee")
            fee_id = fee.get("id") if isinstance(fee, Mapping) else fee
            return intent.get("id"), charge.get("id"), fee_id
        return intent.get("id"), charge if isinstance(charge, str) else None, None
    return intent if isinstance(intent, str) else None, None, None


def confirm_from_session(
    conn: psycopg.Connection,
    session: Mapping[str, Any],
    *,
    account: str | None,
    now: datetime | None = None,
) -> list[Notice]:
    """
    Confirme la séance d'une session Checkout payée. Idempotent : un deuxième appel (webhook
    rejoué, retour sur le site après le webhook) ne change rien. Un paiement arrivé sur une
    séance expirée confirme si le créneau est encore libre, sinon déclenche un remboursement
    intégral automatique (notice `auto_refund`).
    """
    now = now or utcnow()
    if session.get("payment_status") != "paid":
        return []
    metadata = session.get("metadata") or {}
    booking_id = metadata.get("booking_id") or session.get("client_reference_id")
    if not booking_id:
        return []
    try:
        UUID(str(booking_id))
    except ValueError:
        return []
    booking = _lock_booking(conn, booking_id)
    if booking is None:
        conn.rollback()
        logger.warning("Coaching : paiement reçu pour une séance inconnue (%s)", booking_id)
        return []
    coach = coaching.get_coach(conn, booking["coach_id"])
    assert coach is not None
    if account and coach["stripe_account_id"] != account:
        conn.rollback()
        logger.error("Coaching : compte Stripe inattendu pour la séance %s", booking_id)
        return [Notice("alert", booking["id"], {"text": "Paiement reçu sur un compte inattendu."})]
    existing = conn.execute(
        "SELECT id FROM payments WHERE booking_id = %s", (booking["id"],)
    ).fetchone()
    if existing:
        conn.rollback()
        return []
    if session.get("amount_total") not in (None, booking["price_cents"]):
        conn.rollback()
        return [
            Notice(
                "alert",
                booking["id"],
                {"text": "Montant payé différent du prix de la séance : vérifier dans Stripe."},
            )
        ]
    intent_id, charge_id, fee_id = _session_ids(session)
    conn.execute(
        """
        INSERT INTO payments (booking_id, stripe_account_id, checkout_session_id,
                              payment_intent_id, charge_id, application_fee_id, amount_cents,
                              commission_cents)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
        """,
        (
            booking["id"],
            coach["stripe_account_id"],
            session.get("id"),
            intent_id,
            charge_id,
            fee_id,
            booking["price_cents"],
            booking["commission_cents"],
        ),
    )
    notices: list[Notice] = []
    if booking["status"] in PENDING_STATUSES:
        _mark_confirmed(conn, booking["id"])
        notices.append(Notice("confirmed", booking["id"]))
    elif booking["status"] in ("expired",) or booking["status"].startswith("cancelled"):
        conn.execute("SELECT id FROM coaches WHERE id = %s FOR UPDATE", (coach["id"],))
        busy = coaching.busy_bookings(
            conn,
            coach["id"],
            booking["starts_at"],
            booking["blocked_until"],
            now=now,
            exclude_booking=booking["id"],
        )
        student_busy = conn.execute(
            f"""
            SELECT 1 FROM bookings b WHERE b.student_id = %(student)s AND b.id <> %(id)s
              AND {BLOCKING_SQL} AND b.starts_at < %(end)s AND b.ends_at > %(start)s LIMIT 1
            """,
            {
                "student": booking["student_id"],
                "id": booking["id"],
                "now": now,
                "start": booking["starts_at"],
                "end": booking["ends_at"],
            },
        ).fetchone()
        if not busy and not student_busy and booking["starts_at"] > now:
            _mark_confirmed(conn, booking["id"])
            notices.append(Notice("confirmed", booking["id"]))
        else:
            notices.append(Notice("auto_refund", booking["id"]))
    conn.commit()
    return notices


def _mark_confirmed(conn: psycopg.Connection, booking_id: UUID) -> None:
    conn.execute(
        """
        UPDATE bookings SET status = 'confirmed', confirmed_at = now(), cancelled_by = NULL,
               cancelled_at = NULL, cancel_reason = NULL, hold_expires_at = NULL,
               updated_at = now()
        WHERE id = %s
        """,
        (booking_id,),
    )


def sync_from_return(
    conn: psycopg.Connection, booking: Mapping[str, Any], session_id: str
) -> list[Notice]:
    """Retour sur `success_url` : relit la session chez Stripe et confirme si elle est payée."""
    if booking["status"] in PAID_STATUSES:
        return []
    coach = coaching.get_coach(conn, booking["coach_id"])
    if coach is None or not coach["stripe_account_id"]:
        return []
    session = stripe.retrieve_checkout_session(session_id, account=coach["stripe_account_id"])
    metadata = session.get("metadata") or {}
    if str(metadata.get("booking_id")) != str(booking["id"]):
        raise CoachingError("Cette session de paiement ne correspond pas à la séance.", status=400)
    return confirm_from_session(conn, session, account=coach["stripe_account_id"])


def handle_session_expired(conn: psycopg.Connection, session: Mapping[str, Any]) -> None:
    """
    Webhook `checkout.session.expired` : la séance expire si sa garde est dépassée. Pour un
    mineur, la garde (48 h) dépasse la session (30 min) : le représentant peut en rouvrir une.
    """
    booking_id = (session.get("metadata") or {}).get("booking_id")
    if not booking_id:
        return
    booking = _lock_booking(conn, booking_id)
    if booking is None or booking["status"] not in PENDING_STATUSES:
        conn.rollback()
        return
    hold = booking["hold_expires_at"]
    if hold is None or hold <= utcnow() + timedelta(minutes=2):
        _expire(conn, booking["id"])
    elif booking["checkout_session_id"] == session.get("id"):
        conn.execute(
            "UPDATE bookings SET checkout_session_id = NULL, updated_at = now() WHERE id = %s",
            (booking["id"],),
        )
    conn.commit()


def expire_due(conn: psycopg.Connection, now: datetime | None = None) -> list[dict[str, Any]]:
    """
    Séances en attente dont la garde est dépassée : `expired`, créneau libéré. Renvoie celles qui
    avaient une session Checkout (à expirer chez Stripe, hors transaction).
    """
    rows = conn.execute(
        """
        UPDATE bookings b SET status = 'expired', cancelled_by = 'system', cancelled_at = now(),
               updated_at = now()
        FROM coaches c
        WHERE c.id = b.coach_id AND b.status IN ('pending_payment', 'pending_parent')
          AND b.hold_expires_at <= %s
        RETURNING b.id, b.checkout_session_id, c.stripe_account_id
        """,
        (now or utcnow(),),
    ).fetchall()
    conn.commit()
    return [row for row in rows if row["checkout_session_id"] and row["stripe_account_id"]]


def expire_stripe_session(conn: psycopg.Connection, row: Mapping[str, Any]) -> list[Notice]:
    """
    Expire chez Stripe la session d'une séance expirée. Erreur ignorée si elle est déjà expirée ;
    si elle a été payée entre-temps, la confirmation l'emporte (cahier, section 5.6).
    """
    try:
        stripe.expire_checkout_session(row["checkout_session_id"], account=row["stripe_account_id"])
        return []
    except stripe.StripeError:
        pass
    try:
        session = stripe.retrieve_checkout_session(
            row["checkout_session_id"], account=row["stripe_account_id"]
        )
    except stripe.StripeError:
        return []
    return confirm_from_session(conn, session, account=row["stripe_account_id"])


# --- Remboursements (section 5.7) ----------------------------------------------------------


class RefundFailed(CoachingError):
    pass


def payment_for_booking(conn: psycopg.Connection, booking_id: UUID | str) -> dict[str, Any] | None:
    return conn.execute(
        "SELECT id, booking_id, stripe_account_id, payment_intent_id, charge_id, amount_cents, "
        "commission_cents, amount_refunded_cents, status FROM payments WHERE booking_id = %s",
        (booking_id,),
    ).fetchone()


def refundable_remaining(conn: psycopg.Connection, payment_id: UUID) -> tuple[int, int]:
    """(montant encore remboursable, commission déjà rendue) d'un paiement."""
    payment = conn.execute(
        "SELECT amount_cents FROM payments WHERE id = %s", (payment_id,)
    ).fetchone()
    done = conn.execute(
        """
        SELECT COALESCE(sum(amount_cents), 0) AS amount,
               COALESCE(sum(commission_refunded_cents), 0) AS commission
        FROM refunds WHERE payment_id = %s AND status IN ('pending', 'succeeded')
        """,
        (payment_id,),
    ).fetchone()
    assert payment is not None and done is not None
    return payment["amount_cents"] - done["amount"], done["commission"]


def refund_payment(
    conn: psycopg.Connection,
    payment_id: UUID,
    *,
    amount_cents: int | None,
    reason: str,
    initiated_by: str,
    actor: Mapping[str, Any] | None,
) -> dict[str, Any]:
    """
    Rembourse tout (`amount_cents` None) ou une partie de ce qui reste. La commission revient au
    coach au prorata (`refund_application_fee=true`) : le coach revient à zéro sur la séance, la
    structure perd seulement les frais Stripe déjà payés.
    """
    payment = conn.execute(
        "SELECT id, booking_id, stripe_account_id, payment_intent_id, amount_cents, "
        "commission_cents FROM payments WHERE id = %s FOR UPDATE",
        (payment_id,),
    ).fetchone()
    if payment is None:
        raise CoachingError("Paiement introuvable.", status=404)
    remaining, commission_done = refundable_remaining(conn, payment["id"])
    amount = remaining if amount_cents is None else amount_cents
    if amount <= 0 or amount > remaining:
        conn.rollback()
        raise CoachingError(
            f"Montant invalide : au plus {remaining / 100:.2f} € restent remboursables.".replace(
                ".", ","
            ),
            code="refund_amount",
        )
    refunded_after = payment["amount_cents"] - remaining + amount
    commission_back = (
        prorated_commission(payment["commission_cents"], refunded_after, payment["amount_cents"])
        - commission_done
    )
    refund = conn.execute(
        """
        INSERT INTO refunds (payment_id, amount_cents, commission_refunded_cents, reason,
                             initiated_by)
        VALUES (%s, %s, %s, %s, %s)
        RETURNING id, payment_id, amount_cents, commission_refunded_cents, reason, initiated_by,
                  status, stripe_refund_id, created_at
        """,
        (payment["id"], amount, commission_back, reason[:500], initiated_by),
    ).fetchone()
    assert refund is not None
    coaching_audit.record(
        conn,
        actor,
        "refund.create",
        "refund",
        refund["id"],
        after={
            "booking_id": payment["booking_id"],
            "amount_cents": amount,
            "commission_refunded_cents": commission_back,
            "reason": reason,
            "initiated_by": initiated_by,
        },
    )
    conn.commit()
    return _send_refund(conn, refund["id"], full=amount == payment["amount_cents"])


def _send_refund(conn: psycopg.Connection, refund_id: UUID, *, full: bool) -> dict[str, Any]:
    row = conn.execute(
        """
        SELECT r.id, r.amount_cents, r.status, p.id AS payment_id, p.booking_id,
               p.stripe_account_id, p.payment_intent_id
        FROM refunds r JOIN payments p ON p.id = r.payment_id WHERE r.id = %s
        """,
        (refund_id,),
    ).fetchone()
    assert row is not None
    params: dict[str, Any] = {
        "payment_intent": row["payment_intent_id"],
        "amount": None if full else row["amount_cents"],
        "refund_application_fee": True,
        "metadata": {"booking_id": str(row["booking_id"]), "refund_id": str(row["id"])},
    }
    try:
        if not row["payment_intent_id"]:
            raise stripe.StripeError("paiement sans identifiant Stripe")
        result = stripe.create_refund(
            params, account=row["stripe_account_id"], idempotency_key=f"refund-{row['id']}"
        )
    except stripe.StripeError as error:
        conn.execute(
            "UPDATE refunds SET status = 'failed', failure_message = %s, updated_at = now() "
            "WHERE id = %s",
            (str(error)[:300], row["id"]),
        )
        conn.commit()
        logger.warning("Coaching : remboursement %s refusé par Stripe : %s", row["id"], error)
        raise RefundFailed(
            "Stripe a refusé le remboursement : l'équipe est prévenue.",
            code="refund_failed",
            status=502,
        ) from error
    status = result.get("status")
    mapped = {"succeeded": "succeeded", "failed": "failed", "canceled": "canceled"}.get(
        str(status), "pending"
    )
    conn.execute(
        "UPDATE refunds SET stripe_refund_id = %s, status = %s, updated_at = now() WHERE id = %s",
        (result.get("id"), mapped, row["id"]),
    )
    _refresh_payment_status(conn, row["payment_id"])
    conn.commit()
    refund = conn.execute(
        "SELECT id, payment_id, amount_cents, commission_refunded_cents, reason, initiated_by, "
        "status, stripe_refund_id, failure_message, created_at FROM refunds WHERE id = %s",
        (row["id"],),
    ).fetchone()
    assert refund is not None
    return refund


def retry_refund(
    conn: psycopg.Connection, actor: Mapping[str, Any], refund_id: UUID
) -> dict[str, Any]:
    """Relance un remboursement refusé (même clé d'idempotence : jamais de double versement)."""
    row = conn.execute(
        "SELECT r.id, r.status, r.amount_cents, p.amount_cents AS total FROM refunds r "
        "JOIN payments p ON p.id = r.payment_id WHERE r.id = %s",
        (refund_id,),
    ).fetchone()
    if row is None:
        raise CoachingError("Remboursement introuvable.", status=404)
    if row["status"] != "failed":
        raise CoachingError("Seul un remboursement refusé peut être relancé.", status=409)
    conn.execute(
        "UPDATE refunds SET status = 'pending', failure_message = NULL, updated_at = now() "
        "WHERE id = %s",
        (refund_id,),
    )
    coaching_audit.record(conn, actor, "refund.retry", "refund", refund_id)
    conn.commit()
    return _send_refund(conn, refund_id, full=row["amount_cents"] == row["total"])


def _refresh_payment_status(conn: psycopg.Connection, payment_id: UUID) -> None:
    conn.execute(
        """
        UPDATE payments p SET
            amount_refunded_cents = r.total,
            status = CASE
                WHEN p.status = 'disputed' THEN 'disputed'
                WHEN r.total >= p.amount_cents THEN 'refunded'
                WHEN r.total > 0 THEN 'partially_refunded'
                ELSE 'succeeded' END,
            updated_at = now()
        FROM (SELECT COALESCE(sum(amount_cents), 0) AS total FROM refunds
              WHERE payment_id = %(id)s AND status IN ('pending', 'succeeded')) r
        WHERE p.id = %(id)s
        """,
        {"id": payment_id},
    )


def handle_charge_refunded(conn: psycopg.Connection, charge: Mapping[str, Any]) -> list[Notice]:
    """
    Webhook `charge.refunded` : nos remboursements en attente passent à « effectués » ; un
    remboursement fait directement dans Stripe (hors du site) est enregistré et signalé.
    """
    intent = charge.get("payment_intent")
    payment = conn.execute(
        "SELECT id, booking_id, amount_cents, commission_cents FROM payments "
        "WHERE payment_intent_id = %s OR charge_id = %s FOR UPDATE",
        (intent, charge.get("id")),
    ).fetchone()
    if payment is None:
        conn.rollback()
        return []
    if charge.get("id"):
        conn.execute(
            "UPDATE payments SET charge_id = COALESCE(charge_id, %s) WHERE id = %s",
            (charge.get("id"), payment["id"]),
        )
    refunded = int(charge.get("amount_refunded") or 0)
    known = conn.execute(
        "SELECT COALESCE(sum(amount_cents), 0) AS total FROM refunds "
        "WHERE payment_id = %s AND status IN ('pending', 'succeeded')",
        (payment["id"],),
    ).fetchone()
    assert known is not None
    if refunded >= known["total"]:
        conn.execute(
            "UPDATE refunds SET status = 'succeeded', updated_at = now() "
            "WHERE payment_id = %s AND status = 'pending'",
            (payment["id"],),
        )
    notices: list[Notice] = []
    if refunded > known["total"]:
        extra = refunded - known["total"]
        _, commission_done = refundable_remaining(conn, payment["id"])
        commission_back = (
            prorated_commission(payment["commission_cents"], refunded, payment["amount_cents"])
            - commission_done
        )
        conn.execute(
            """
            INSERT INTO refunds (payment_id, amount_cents, commission_refunded_cents, reason,
                                 initiated_by, status)
            VALUES (%s, %s, %s, 'Remboursement effectué directement dans Stripe', 'system',
                    'succeeded')
            """,
            (payment["id"], extra, max(commission_back, 0)),
        )
        coaching_audit.record(
            conn,
            None,
            "refund.external",
            "payment",
            payment["id"],
            after={"booking_id": payment["booking_id"], "amount_cents": extra},
        )
        notices.append(
            Notice(
                "alert",
                payment["booking_id"],
                {"text": f"Remboursement de {extra / 100:.2f} € fait hors du site, dans Stripe."},
            )
        )
    _refresh_payment_status(conn, payment["id"])
    conn.commit()
    return notices


# --- Annulations et clôture (section 7.5) --------------------------------------------------


def _set_cancelled(
    conn: psycopg.Connection, booking_id: UUID, status: str, by: str, reason: str | None
) -> None:
    conn.execute(
        """
        UPDATE bookings SET status = %s, cancelled_by = %s, cancel_reason = %s,
               cancelled_at = now(), updated_at = now()
        WHERE id = %s
        """,
        (status, by, (reason or "").strip()[:500] or None, booking_id),
    )


def _refund_if_paid(
    conn: psycopg.Connection,
    booking_id: UUID,
    *,
    amount_cents: int | None,
    reason: str,
    initiated_by: str,
    actor: Mapping[str, Any] | None,
) -> tuple[int, bool]:
    """(montant remboursé, échec) ; rien à faire si la séance n'a pas de paiement."""
    payment = payment_for_booking(conn, booking_id)
    if payment is None:
        return 0, False
    remaining, _ = refundable_remaining(conn, payment["id"])
    if remaining <= 0:
        return 0, False
    try:
        refund = refund_payment(
            conn,
            payment["id"],
            amount_cents=amount_cents,
            reason=reason,
            initiated_by=initiated_by,
            actor=actor,
        )
    except RefundFailed:
        return amount_cents if amount_cents is not None else remaining, True
    return refund["amount_cents"], False


def cancel_by_student(
    conn: psycopg.Connection,
    user: Mapping[str, Any],
    booking_id: UUID,
    *,
    now: datetime | None = None,
) -> tuple[dict[str, Any], list[Notice]]:
    """
    Élève : une réservation en attente est simplement abandonnée (créneau libéré) ; une séance
    confirmée est annulée, remboursée en totalité jusqu'à `refundable_until`, sinon pas du tout.
    """
    now = now or utcnow()
    booking = _lock_booking(conn, booking_id)
    if booking is None or str(booking["student_id"]) != str(user["id"]):
        conn.rollback()
        raise CoachingError("Séance introuvable.", status=404)
    if booking["status"] in PENDING_STATUSES:
        _expire(conn, booking["id"], reason="Abandonnée par l'élève")
        conn.commit()
        coach = coaching.get_coach(conn, booking["coach_id"])
        if booking["checkout_session_id"] and coach and coach["stripe_account_id"]:
            expire_stripe_session(
                conn,
                {
                    "checkout_session_id": booking["checkout_session_id"],
                    "stripe_account_id": coach["stripe_account_id"],
                },
            )
        return get_booking(conn, booking["id"]) or booking, []
    if booking["status"] != "confirmed" or booking["starts_at"] <= now:
        conn.rollback()
        raise CoachingError(
            "Cette séance ne peut plus être annulée.", code="not_cancellable", status=409
        )
    refundable = now <= booking["refundable_until"]
    _set_cancelled(conn, booking["id"], "cancelled_student", "student", None)
    conn.commit()
    refunded, failed = (0, False)
    if refundable:
        refunded, failed = _refund_if_paid(
            conn,
            booking["id"],
            amount_cents=None,
            reason="Annulation par l'élève dans le délai",
            initiated_by="student",
            actor=user,
        )
    notices = [Notice("cancelled", booking["id"], {"by": "student", "refunded_cents": refunded})]
    if failed:
        notices.append(Notice("alert", booking["id"], {"text": "Remboursement refusé par Stripe."}))
    return get_booking(conn, booking["id"]) or booking, notices


def cancel_by_coach(
    conn: psycopg.Connection,
    coach: Mapping[str, Any],
    booking_id: UUID,
    reason: str | None,
    *,
    now: datetime | None = None,
) -> tuple[dict[str, Any], list[Notice]]:
    """Coach : annulation avant le début, remboursement total automatique, élève prévenu."""
    now = now or utcnow()
    booking = _lock_booking(conn, booking_id)
    if booking is None or booking["coach_id"] != coach["id"]:
        conn.rollback()
        raise CoachingError("Séance introuvable.", status=404)
    if booking["status"] != "confirmed" or booking["starts_at"] <= now:
        conn.rollback()
        raise CoachingError(
            "Cette séance ne peut plus être annulée.", code="not_cancellable", status=409
        )
    _set_cancelled(conn, booking["id"], "cancelled_coach", "coach", reason)
    conn.commit()
    refunded, failed = _refund_if_paid(
        conn,
        booking["id"],
        amount_cents=None,
        reason="Annulation par le coach",
        initiated_by="coach",
        actor=None,
    )
    notices = [
        Notice(
            "cancelled",
            booking["id"],
            {"by": "coach", "refunded_cents": refunded, "reason": reason},
        )
    ]
    if failed:
        notices.append(Notice("alert", booking["id"], {"text": "Remboursement refusé par Stripe."}))
    recent = conn.execute(
        "SELECT count(*) AS n FROM bookings WHERE coach_id = %s AND status = 'cancelled_coach' "
        "AND cancelled_at > now() - interval '30 days'",
        (coach["id"],),
    ).fetchone()
    if recent and recent["n"] >= REPEATED_CANCELLATIONS:
        notices.append(
            Notice(
                "alert",
                booking["id"],
                {"text": f"{coach['display_name']} a annulé {recent['n']} séances en 30 jours."},
            )
        )
    if coach["status"] == "suspended":
        notices.append(
            Notice(
                "alert", booking["id"], {"text": "Remboursement d'une séance d'un coach suspendu."}
            )
        )
    return get_booking(conn, booking["id"]) or booking, notices


def cancel_by_admin(
    conn: psycopg.Connection,
    actor: Mapping[str, Any],
    booking_id: UUID,
    *,
    amount_cents: int | None,
    reason: str,
) -> tuple[dict[str, Any], list[Notice]]:
    """Administration : annulation à tout moment, remboursement total ou partiel, motif obligatoire."""
    if not reason.strip():
        raise CoachingError("Le motif est obligatoire.", code="reason_required")
    booking = _lock_booking(conn, booking_id)
    if booking is None:
        conn.rollback()
        raise CoachingError("Séance introuvable.", status=404)
    if booking["status"] not in (*PENDING_STATUSES, "confirmed"):
        conn.rollback()
        raise CoachingError(
            "Cette séance ne peut plus être annulée.", code="not_cancellable", status=409
        )
    before = booking["status"]
    _set_cancelled(conn, booking["id"], "cancelled_admin", "admin", reason)
    coaching_audit.record(
        conn,
        actor,
        "booking.cancel",
        "booking",
        booking["id"],
        before={"status": before},
        after={"status": "cancelled_admin", "reason": reason, "amount_cents": amount_cents},
    )
    conn.commit()
    refunded, failed = _refund_if_paid(
        conn,
        booking["id"],
        amount_cents=amount_cents,
        reason=f"Annulation par l'administration : {reason}",
        initiated_by="admin",
        actor=actor,
    )
    if failed:
        raise RefundFailed(
            "Séance annulée, mais Stripe a refusé le remboursement : relance-le depuis Paiements.",
            code="refund_failed",
            status=502,
        )
    coach = coaching.get_coach(conn, booking["coach_id"])
    notices = [Notice("cancelled", booking["id"], {"by": "admin", "refunded_cents": refunded})]
    if coach and coach["status"] == "suspended" and refunded:
        notices.append(
            Notice(
                "alert", booking["id"], {"text": "Remboursement d'une séance d'un coach suspendu."}
            )
        )
    return get_booking(conn, booking["id"]) or booking, notices


def admin_refund(
    conn: psycopg.Connection,
    actor: Mapping[str, Any],
    payment_id: UUID,
    *,
    amount_cents: int | None,
    reason: str,
) -> tuple[dict[str, Any], list[Notice]]:
    """Remboursement sans annulation (séance passée, geste commercial…), motif obligatoire."""
    if not reason.strip():
        raise CoachingError("Le motif est obligatoire.", code="reason_required")
    refund = refund_payment(
        conn,
        payment_id,
        amount_cents=amount_cents,
        reason=reason,
        initiated_by="admin",
        actor=actor,
    )
    payment = conn.execute(
        "SELECT p.booking_id, c.status FROM payments p JOIN bookings b ON b.id = p.booking_id "
        "JOIN coaches c ON c.id = b.coach_id WHERE p.id = %s",
        (payment_id,),
    ).fetchone()
    assert payment is not None
    notices = [
        Notice("refunded", payment["booking_id"], {"refunded_cents": refund["amount_cents"]})
    ]
    if payment["status"] == "suspended":
        notices.append(
            Notice(
                "alert",
                payment["booking_id"],
                {"text": "Remboursement d'une séance d'un coach suspendu."},
            )
        )
    return refund, notices


def close_by_coach(
    conn: psycopg.Connection,
    coach: Mapping[str, Any] | None,
    booking_id: UUID,
    *,
    outcome: str,
    report: str | None,
    actor: Mapping[str, Any] | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Clôture après l'heure de début : séance faite (`completed`) ou élève absent."""
    now = now or utcnow()
    if outcome not in ("completed", "no_show_student"):
        raise CoachingError("Issue inconnue.")
    booking = _lock_booking(conn, booking_id)
    if booking is None or (coach is not None and booking["coach_id"] != coach["id"]):
        conn.rollback()
        raise CoachingError("Séance introuvable.", status=404)
    if booking["status"] != "confirmed":
        conn.rollback()
        raise CoachingError("Cette séance n'est plus à clôturer.", code="not_closable", status=409)
    if booking["starts_at"] > now:
        conn.rollback()
        raise CoachingError("La séance n'a pas encore commencé.", code="not_started", status=409)
    conn.execute(
        """
        UPDATE bookings SET status = %s, closed_at = now(), coach_report = COALESCE(%s, coach_report),
               updated_at = now()
        WHERE id = %s
        """,
        (outcome, (report or "").strip()[:5000] or None, booking["id"]),
    )
    if actor is not None:
        coaching_audit.record(
            conn, actor, "booking.close", "booking", booking["id"], after={"status": outcome}
        )
    conn.commit()
    return get_booking(conn, booking["id"]) or booking


def save_report(
    conn: psycopg.Connection, coach: Mapping[str, Any], booking_id: UUID, report: str | None
) -> dict[str, Any]:
    booking = get_booking(conn, booking_id)
    if booking is None or booking["coach_id"] != coach["id"]:
        raise CoachingError("Séance introuvable.", status=404)
    if booking["status"] not in ("completed", "no_show_student", "confirmed"):
        raise CoachingError("Compte rendu impossible pour cette séance.", status=409)
    conn.execute(
        "UPDATE bookings SET coach_report = %s, updated_at = now() WHERE id = %s",
        ((report or "").strip()[:5000] or None, booking_id),
    )
    conn.commit()
    return get_booking(conn, booking_id) or booking


def report_coach_no_show(
    conn: psycopg.Connection,
    user: Mapping[str, Any],
    booking_id: UUID,
    *,
    now: datetime | None = None,
) -> tuple[dict[str, Any], list[Notice]]:
    """L'élève signale l'absence du coach ; l'administration tranche (`no_show_coach`)."""
    now = now or utcnow()
    booking = _lock_booking(conn, booking_id)
    if booking is None or str(booking["student_id"]) != str(user["id"]):
        conn.rollback()
        raise CoachingError("Séance introuvable.", status=404)
    if booking["status"] not in ("confirmed", "completed") or booking["starts_at"] > now:
        conn.rollback()
        raise CoachingError(
            "Signalement impossible pour cette séance.", code="not_reportable", status=409
        )
    if now > booking["starts_at"] + timedelta(days=NO_SHOW_REPORT_DAYS):
        conn.rollback()
        raise CoachingError(
            "Le délai de signalement (7 jours) est dépassé.", code="too_late", status=409
        )
    if booking["no_show_reported_at"] is None:
        conn.execute(
            "UPDATE bookings SET no_show_reported_at = now(), updated_at = now() WHERE id = %s",
            (booking["id"],),
        )
    conn.commit()
    return get_booking(conn, booking["id"]) or booking, [
        Notice("alert", booking["id"], {"text": "Un élève signale l'absence de son coach."})
    ]


def validate_coach_no_show(
    conn: psycopg.Connection, actor: Mapping[str, Any], booking_id: UUID
) -> tuple[dict[str, Any], list[Notice]]:
    """Administration : absence du coach confirmée, remboursement total."""
    booking = _lock_booking(conn, booking_id)
    if booking is None:
        conn.rollback()
        raise CoachingError("Séance introuvable.", status=404)
    if booking["status"] not in ("confirmed", "completed", "no_show_student"):
        conn.rollback()
        raise CoachingError("Impossible pour cette séance.", status=409)
    before = booking["status"]
    conn.execute(
        "UPDATE bookings SET status = 'no_show_coach', closed_at = COALESCE(closed_at, now()), "
        "updated_at = now() WHERE id = %s",
        (booking["id"],),
    )
    coaching_audit.record(
        conn,
        actor,
        "booking.no_show_coach",
        "booking",
        booking["id"],
        before={"status": before},
        after={"status": "no_show_coach"},
    )
    conn.commit()
    refunded, failed = _refund_if_paid(
        conn,
        booking["id"],
        amount_cents=None,
        reason="Absence du coach",
        initiated_by="admin",
        actor=actor,
    )
    if failed:
        raise RefundFailed(
            "Absence enregistrée, mais Stripe a refusé le remboursement : relance-le.",
            code="refund_failed",
            status=502,
        )
    return get_booking(conn, booking["id"]) or booking, [
        Notice("refunded", booking["id"], {"refunded_cents": refunded})
    ]


# --- Accord parental (section 7.4) ---------------------------------------------------------


def consent_by_token(conn: psycopg.Connection, token: str) -> dict[str, Any] | None:
    return conn.execute(
        """
        SELECT pc.id, pc.student_id, pc.booking_id, pc.parent_email, pc.expires_at,
               pc.accepted_at, pc.valid_until, pc.terms_version
        FROM parental_consents pc WHERE pc.token_hash = %s
        """,
        (hash_token(token),),
    ).fetchone()


def accept_consent(
    conn: psycopg.Connection,
    token: str,
    *,
    ip: str | None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """
    Accord explicite du représentant légal (jamais à l'ouverture du lien) : valable 12 mois pour
    le compte de l'élève. La séance passe en attente de paiement (garde inchangée : 48 h).
    """
    now = now or utcnow()
    consent = consent_by_token(conn, token)
    if consent is None:
        raise CoachingError("Lien invalide.", code="invalid_token", status=404)
    if consent["expires_at"] <= now:
        raise CoachingError("Ce lien a expiré.", code="expired_token", status=410)
    booking = _lock_booking(conn, consent["booking_id"]) if consent["booking_id"] else None
    if booking is None or booking["status"] not in PENDING_STATUSES:
        conn.rollback()
        raise CoachingError("Cette demande n'est plus en attente.", code="not_pending", status=409)
    if consent["accepted_at"] is None:
        conn.execute(
            """
            UPDATE parental_consents SET accepted_at = %s, accepted_ip_hash = %s,
                   terms_version = %s, valid_until = %s
            WHERE id = %s
            """,
            (
                now,
                hash_ip(ip),
                app_settings.terms_version,
                now + timedelta(days=365),
                consent["id"],
            ),
        )
    if booking["status"] == "pending_parent":
        conn.execute(
            "UPDATE bookings SET status = 'pending_payment', updated_at = now() WHERE id = %s",
            (booking["id"],),
        )
    conn.commit()
    updated = consent_by_token(conn, token)
    assert updated is not None
    return updated


def parent_checkout(
    conn: psycopg.Connection, token: str, *, base_url: str, now: datetime | None = None
) -> str:
    """Session Checkout ouverte par le représentant (relançable tant que la garde de 48 h court)."""
    now = now or utcnow()
    consent = consent_by_token(conn, token)
    if consent is None:
        raise CoachingError("Lien invalide.", code="invalid_token", status=404)
    if consent["expires_at"] <= now:
        raise CoachingError("Ce lien a expiré.", code="expired_token", status=410)
    if valid_consent(conn, consent["student_id"], now) is None:
        raise CoachingError("Donne d'abord ton accord.", code="consent_required", status=409)
    if not consent["booking_id"]:
        raise CoachingError("Cette demande n'est plus en attente.", code="not_pending", status=409)
    booking = get_booking(conn, consent["booking_id"])
    if booking is not None and booking["status"] == "pending_parent":
        conn.execute(
            "UPDATE bookings SET status = 'pending_payment', updated_at = now() WHERE id = %s",
            (booking["id"],),
        )
        conn.commit()
    return open_checkout(
        conn,
        consent["booking_id"],
        success_url=f"{base_url}/coaching/accord/{token}?session_id={{CHECKOUT_SESSION_ID}}",
        cancel_url=f"{base_url}/coaching/accord/{token}?annule=1",
        now=now,
    )


# --- Lecture -------------------------------------------------------------------------------


def bookings_view(
    conn: psycopg.Connection,
    *,
    where: str,
    params: Mapping[str, Any],
    order: str = "b.starts_at DESC",
    limit: int = 200,
) -> list[dict[str, Any]]:
    """Séances avec coach, offre, élève et paiement (requêtes des listes et des fiches)."""
    return conn.execute(
        f"""
        SELECT b.id, b.status, b.starts_at, b.ends_at, b.price_cents, b.commission_bps,
               b.commission_cents, b.coach_net_cents, b.payer_kind, b.student_note,
               b.refundable_until, b.hold_expires_at, b.cancelled_by, b.cancel_reason,
               b.cancelled_at, b.confirmed_at, b.closed_at, b.coach_report,
               b.no_show_reported_at, b.created_at, b.accepted_terms_version, b.accepted_at,
               b.lol_account_declared, b.no_account_sharing_ack, b.withdrawal_ack,
               b.non_refundable_ack, b.coach_id, b.student_id, b.offer_id,
               o.title AS offer_title, o.duration_minutes, o.session_type,
               c.slug AS coach_slug, c.display_name AS coach_name, COALESCE(c.photo_url, (SELECT cu.avatar_url FROM users cu WHERE cu.id = c.user_id))
                   AS coach_photo,
               c.timezone AS coach_timezone, c.discord_private, c.visio_url,
               c.stripe_account_id,
               u.display_name AS student_name, u.avatar_url AS student_avatar,
               p.id AS payment_id, p.payment_intent_id, p.amount_refunded_cents,
               p.status AS payment_status,
               COALESCE((SELECT array_agg(bp.display_name ORDER BY bp.display_name)
                         FROM booking_participants bp WHERE bp.booking_id = b.id), '{{}}')
                   AS participants
        FROM bookings b
        JOIN coach_offers o ON o.id = b.offer_id
        JOIN coaches c ON c.id = b.coach_id
        JOIN users u ON u.id = b.student_id
        LEFT JOIN payments p ON p.booking_id = b.id
        WHERE {where}
        ORDER BY {order}
        LIMIT {int(limit)}
        """,
        params,
    ).fetchall()


def booking_detail(conn: psycopg.Connection, booking_id: UUID | str) -> dict[str, Any] | None:
    rows = bookings_view(conn, where="b.id = %(id)s", params={"id": booking_id})
    return rows[0] if rows else None


def refunds_of(conn: psycopg.Connection, payment_id: UUID | None) -> list[dict[str, Any]]:
    if payment_id is None:
        return []
    return conn.execute(
        "SELECT id, amount_cents, commission_refunded_cents, reason, initiated_by, status, "
        "stripe_refund_id, failure_message, created_at FROM refunds WHERE payment_id = %s "
        "ORDER BY created_at",
        (payment_id,),
    ).fetchall()


def evidence(conn: psycopg.Connection, booking_id: UUID) -> dict[str, Any]:
    """Export de preuves d'une séance (litige) : horodatages, cases cochées, clôture, compte rendu."""
    detail = booking_detail(conn, booking_id)
    if detail is None:
        raise CoachingError("Séance introuvable.", status=404)
    consent = conn.execute(
        "SELECT accepted_at, terms_version, valid_until, accepted_ip_hash IS NOT NULL AS ip_proof "
        "FROM parental_consents WHERE booking_id = %s AND accepted_at IS NOT NULL",
        (booking_id,),
    ).fetchone()
    payment = conn.execute(
        "SELECT payment_intent_id, charge_id, application_fee_id, amount_cents, created_at "
        "FROM payments WHERE booking_id = %s",
        (booking_id,),
    ).fetchone()
    return {
        "seance": {
            "id": detail["id"],
            "coach": detail["coach_name"],
            "eleve": detail["student_name"],
            "offre": detail["offer_title"],
            "debut": detail["starts_at"],
            "fin": detail["ends_at"],
            "statut": detail["status"],
            "prix_cents": detail["price_cents"],
            "payeur": detail["payer_kind"],
            "reservee_le": detail["created_at"],
            "confirmee_le": detail["confirmed_at"],
            "cloturee_le": detail["closed_at"],
            "compte_rendu": detail["coach_report"],
            "annulee_le": detail["cancelled_at"],
            "annulee_par": detail["cancelled_by"],
            "motif": detail["cancel_reason"],
        },
        "cases_cochees": {
            "version_des_textes": detail["accepted_terms_version"],
            "horodatage": detail["accepted_at"],
            "cgv": True,
            "pas_de_partage_de_compte_ni_de_boost": detail["no_account_sharing_ack"],
            "compte_lol_actif": detail["lol_account_declared"],
            "execution_et_retractation": detail["withdrawal_ack"],
            "non_remboursable": detail["non_refundable_ack"],
        },
        "accord_parental": consent,
        "paiement": payment,
        "remboursements": refunds_of(conn, detail["payment_id"]),
    }
