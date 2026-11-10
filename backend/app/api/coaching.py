"""
Coaching : routes publiques, élève, représentant légal et webhook Stripe (docs/coaching.md).

Garde-fou d'ouverture : tant que `COACHING_PUBLIC=false`, les routes publiques et élève répondent
404 sauf aux administrateurs du coaching et aux bêta-testeurs (`CoachingVisitor`). Les liens du
représentant légal (jeton personnel) et le webhook Stripe n'en dépendent pas.
"""

import json
import logging
from datetime import date
from typing import Annotated, Any
from uuid import UUID

import psycopg
from fastapi import APIRouter, BackgroundTasks, HTTPException, Query, Request, Response, status

from app.api.coaching_common import (
    alert,
    base_url,
    booking_for_student,
    notify,
    public_coach,
)
from app.api.deps import CoachingMember, CoachingVisitor, Conn
from app.core.config import settings
from app.core.request_limit import SlidingWindowLimiter
from app.models.coaching import BookingIn, ConsentAcceptIn
from app.services import coaching, coaching_bookings, coaching_notify, coaching_stripe
from app.services import coaching_stripe_api as stripe
from app.services.coaching import CoachingError
from app.services.coaching_bookings import BookingRequest
from app.services.coaching_rules import PENDING_STATUSES, monday_of

logger = logging.getLogger("uvicorn.error")

router = APIRouter(prefix="/api/coaching", tags=["coaching"])

ONE_HOUR = 3600
_booking_limiter = SlidingWindowLimiter(ONE_HOUR)
_consent_limiter = SlidingWindowLimiter(ONE_HOUR)
_webhook_limiter = SlidingWindowLimiter(60)
BOOKINGS_PER_USER_PER_HOUR = 20
CONSENT_PER_IP_PER_HOUR = 60
WEBHOOK_PER_IP_PER_MINUTE = 600


def _ip(request: Request) -> str:
    return request.client.host if request.client else "inconnue"


def _limit(limiter: SlidingWindowLimiter, key: str, limit: int, retry: int) -> None:
    if not limiter.allow(key, limit):
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "Trop de tentatives en peu de temps. Réessaie plus tard.",
            headers={"Retry-After": str(retry)},
        )


def _visible_coach(
    conn: psycopg.Connection, slug: str, user: dict[str, Any] | None
) -> dict[str, Any]:
    """Profil public : actif ou suspendu (message dédié) ; brouillon visible du coach seul."""
    coach = coaching.get_by_slug(conn, slug)
    if coach is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Coach introuvable")
    own = user is not None and str(coach["user_id"]) == str(user["id"])
    if coach["status"] in ("draft", "pending") and not own:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Coach introuvable")
    return coach


# --- Public ---------------------------------------------------------------------------------


@router.get("/info")
def coaching_info(conn: Conn, _: CoachingVisitor) -> dict[str, Any]:
    """Règles affichées aux élèves (commission, préavis, délai de remboursement, horizon)."""
    cfg = coaching.get_settings(conn)
    return {
        "commission_bps": cfg["commission_bps"],
        "min_notice_hours": cfg["min_notice_hours"],
        "refund_deadline_hours": cfg["refund_deadline_hours"],
        "booking_horizon_days": cfg["booking_horizon_days"],
        "hold_minutes": cfg["hold_minutes"],
        "parent_hold_hours": cfg["parent_hold_hours"],
        "terms_version": settings.terms_version,
    }


@router.get("/coaches")
def list_coaches(conn: Conn, _: CoachingVisitor) -> list[dict[str, Any]]:
    """Coachs actifs et réservables, ordre alphabétique (aucune mise en avant)."""
    return [
        public_coach(
            item["coach"],
            offers=item["offers"],
            bookable=True,
            next_slot=item["next_slot"],
            min_price_cents=item["min_price_cents"],
            verified_references=item["verified_references"],
        )
        for item in coaching.public_coaches(conn)
    ]


@router.get("/coaches/{slug}")
def get_coach(slug: str, conn: Conn, user: CoachingVisitor) -> dict[str, Any]:
    coach = _visible_coach(conn, slug, user)
    offers = coaching.list_offers(conn, coach["id"], active_only=True)
    bookable = coaching.is_bookable(coach) and bool(offers)
    shortest = min((o["duration_minutes"] for o in offers), default=None)
    return public_coach(
        coach,
        offers=offers,
        references=coaching.list_references(conn, coach["id"], verified_only=True),
        steps=coaching.list_method_steps(conn, coach["id"]),
        bookable=bookable,
        next_slot=(
            coaching.next_slot(conn, coach, duration_minutes=shortest)
            if bookable and shortest
            else None
        ),
        min_price_cents=min((o["price_cents"] for o in offers), default=None),
    )


@router.get("/coaches/{slug}/calendar")
def coach_calendar(
    slug: str,
    conn: Conn,
    user: CoachingVisitor,
    week: Annotated[date | None, Query()] = None,
    offer_id: Annotated[UUID | None, Query()] = None,
    tz: Annotated[str | None, Query(max_length=64)] = None,
) -> dict[str, Any]:
    """
    Cellules de 30 min (UTC, le front affiche dans le fuseau du navigateur) : `free`, `booked`,
    `holding`, `closed` (absentes de la liste), `mine` ; départs possibles pour l'offre. Jamais
    d'identité.
    """
    coach = _visible_coach(conn, slug, user)
    offer = coaching.get_offer(conn, offer_id) if offer_id else None
    if offer is not None and (offer["coach_id"] != coach["id"] or not offer["active"]):
        offer = None
    return coaching.calendar(
        conn,
        coach,
        monday=monday_of(week or coaching.utcnow().date()),
        viewer_tz=tz,
        offer=offer,
        viewer_id=user["id"] if user else None,
    )


# --- Élève ----------------------------------------------------------------------------------


@router.get("/me")
def my_coaching(conn: Conn, user: CoachingMember) -> dict[str, Any]:
    """
    Ce dont le récapitulatif a besoin : date de naissance déjà connue ? accord parental valable ?
    Rien qui permette de retrouver la date de naissance n'est renvoyé.
    """
    birth = coaching_bookings.get_birth_date(conn, user["id"])
    consent = coaching_bookings.valid_consent(conn, user["id"], coaching.utcnow())
    return {
        "birth_date_set": birth is not None,
        "consent": (
            {
                "valid_until": consent["valid_until"],
                "parent_email": coaching_bookings.mask_email(consent["parent_email"]),
            }
            if consent
            else None
        ),
        "is_coach": coaching.get_by_user(conn, user["id"]) is not None,
    }


@router.post("/bookings", status_code=status.HTTP_201_CREATED)
def create_booking(
    data: BookingIn,
    request: Request,
    background: BackgroundTasks,
    conn: Conn,
    user: CoachingMember,
) -> dict[str, Any]:
    _limit(_booking_limiter, str(user["id"]), BOOKINGS_PER_USER_PER_HOUR, ONE_HOUR)
    result = coaching_bookings.create_booking(
        conn,
        user,
        data.coach_slug,
        BookingRequest(
            offer_id=data.offer_id,
            starts_at=data.starts_at,
            note=data.note,
            participants=data.participants,
            accept_terms=data.accept_terms,
            no_account_sharing=data.no_account_sharing,
            lol_account=data.lol_account,
            withdrawal_ack=data.withdrawal_ack,
            non_refundable_ack=data.non_refundable_ack,
            birth_date=data.birth_date,
            parent_email=data.parent_email,
        ),
        base_url=base_url(request),
    )
    notify(background, conn, result.notices)
    return {
        "id": result.booking["id"],
        "status": result.booking["status"],
        "payer_kind": result.booking["payer_kind"],
        "hold_expires_at": result.booking["hold_expires_at"],
        "checkout_url": result.checkout_url,
    }


@router.get("/bookings")
def my_bookings(conn: Conn, user: CoachingMember) -> list[dict[str, Any]]:
    rows = coaching_bookings.bookings_view(
        conn,
        where="b.student_id = %(student)s AND b.status <> 'expired'",
        params={"student": user["id"]},
    )
    return [booking_for_student(row) for row in rows]


def _own_booking(
    conn: psycopg.Connection, booking_id: UUID, user: dict[str, Any]
) -> dict[str, Any]:
    row = coaching_bookings.booking_detail(conn, booking_id)
    if row is None or str(row["student_id"]) != str(user["id"]):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Séance introuvable")
    return row


@router.get("/bookings/{booking_id}")
def get_booking(
    booking_id: UUID,
    background: BackgroundTasks,
    conn: Conn,
    user: CoachingMember,
    session_id: Annotated[str | None, Query(max_length=255)] = None,
) -> dict[str, Any]:
    """
    Fiche d'une séance de l'élève. Avec `session_id` (retour de Stripe), la session est relue
    et la séance confirmée si elle est payée (le webhook peut arriver après, ou jamais).
    """
    row = _own_booking(conn, booking_id, user)
    if session_id and row["status"] in (*PENDING_STATUSES, "expired"):
        try:
            notify(background, conn, coaching_bookings.sync_from_return(conn, row, session_id))
        except stripe.StripeError as error:
            logger.warning("Coaching : relecture de la session impossible : %s", error)
        row = _own_booking(conn, booking_id, user)
    return booking_for_student(row)


@router.post("/bookings/{booking_id}/checkout")
def resume_checkout(
    booking_id: UUID, request: Request, conn: Conn, user: CoachingMember
) -> dict[str, Any]:
    """Reprendre le paiement d'une réservation encore gardée (élève majeur)."""
    row = _own_booking(conn, booking_id, user)
    if row["payer_kind"] != "student":
        raise CoachingError("Le paiement est fait par ton représentant légal.", status=409)
    base = base_url(request)
    try:
        url = coaching_bookings.open_checkout(
            conn,
            booking_id,
            success_url=f"{base}/coaching/reservation/{booking_id}?session_id={{CHECKOUT_SESSION_ID}}",
            cancel_url=f"{base}/coaching/{row['coach_slug']}?annule={booking_id}",
        )
    except stripe.StripeError as error:
        raise CoachingError(
            "Le paiement n'a pas pu être préparé. Réessaie dans quelques minutes.",
            code="payment_unavailable",
            status=502,
        ) from error
    return {"checkout_url": url}


@router.post("/bookings/{booking_id}/cancel")
def cancel_booking(
    booking_id: UUID, background: BackgroundTasks, conn: Conn, user: CoachingMember
) -> dict[str, Any]:
    _, notices = coaching_bookings.cancel_by_student(conn, user, booking_id)
    notify(background, conn, notices)
    return booking_for_student(_own_booking(conn, booking_id, user))


@router.post("/bookings/{booking_id}/report-no-show")
def report_no_show(
    booking_id: UUID, background: BackgroundTasks, conn: Conn, user: CoachingMember
) -> dict[str, Any]:
    _, notices = coaching_bookings.report_coach_no_show(conn, user, booking_id)
    notify(background, conn, notices)
    return booking_for_student(_own_booking(conn, booking_id, user))


@router.get("/bookings/{booking_id}/ics")
def booking_ics(booking_id: UUID, conn: Conn, user: CoachingMember) -> Response:
    row = _own_booking(conn, booking_id, user)
    if row["status"] not in ("confirmed", "completed"):
        raise HTTPException(status.HTTP_409_CONFLICT, "Séance non confirmée")
    context = coaching_notify.booking_context(conn, booking_id)
    assert context is not None
    return Response(
        coaching_notify.build_ics(context),
        media_type="text/calendar; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="seance-coaching.ics"'},
    )


# --- Représentant légal (lien personnel, sans compte) ---------------------------------------


def _consent_view(conn: psycopg.Connection, token: str) -> dict[str, Any]:
    consent = coaching_bookings.consent_by_token(conn, token)
    if consent is None or consent["booking_id"] is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Lien invalide")
    row = coaching_bookings.booking_detail(conn, consent["booking_id"])
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Lien invalide")
    cfg = coaching.get_settings(conn)
    now = coaching.utcnow()
    valid = coaching_bookings.valid_consent(conn, consent["student_id"], now)
    return {
        "status": row["status"],
        "student_name": row["student_name"],
        "coach": {
            "display_name": row["coach_name"],
            "photo_url": row["coach_photo"],
            "slug": row["coach_slug"],
        },
        "offer_title": row["offer_title"],
        "duration_minutes": row["duration_minutes"],
        "starts_at": row["starts_at"],
        "ends_at": row["ends_at"],
        "price_cents": row["price_cents"],
        "refundable_until": row["refundable_until"],
        "refund_deadline_hours": cfg["refund_deadline_hours"],
        "expires_at": consent["expires_at"],
        "expired": consent["expires_at"] <= now,
        "accepted_at": consent["accepted_at"] or (valid["accepted_at"] if valid else None),
        "consent_valid_until": valid["valid_until"] if valid else None,
        "terms_version": settings.terms_version,
    }


@router.get("/accord/{token}")
def consent_page(token: str, request: Request, conn: Conn) -> dict[str, Any]:
    """Récapitulatif pour le représentant (ne vaut JAMAIS accord : il faut cliquer)."""
    _limit(_consent_limiter, _ip(request), CONSENT_PER_IP_PER_HOUR, ONE_HOUR)
    return _consent_view(conn, token)


@router.post("/accord/{token}/accept")
def consent_accept(
    token: str, data: ConsentAcceptIn, request: Request, conn: Conn
) -> dict[str, Any]:
    _limit(_consent_limiter, _ip(request), CONSENT_PER_IP_PER_HOUR, ONE_HOUR)
    coaching_bookings.accept_consent(conn, token, ip=_ip(request))
    return _consent_view(conn, token)


@router.post("/accord/{token}/checkout")
def consent_checkout(token: str, request: Request, conn: Conn) -> dict[str, Any]:
    _limit(_consent_limiter, _ip(request), CONSENT_PER_IP_PER_HOUR, ONE_HOUR)
    try:
        url = coaching_bookings.parent_checkout(conn, token, base_url=base_url(request))
    except stripe.StripeError as error:
        raise CoachingError(
            "Le paiement n'a pas pu être préparé. Réessaie dans quelques minutes.",
            code="payment_unavailable",
            status=502,
        ) from error
    return {"checkout_url": url}


@router.post("/accord/{token}/sync")
def consent_sync(
    token: str,
    request: Request,
    background: BackgroundTasks,
    conn: Conn,
    session_id: Annotated[str, Query(max_length=255)],
) -> dict[str, Any]:
    """Retour du représentant après paiement : relecture de la session, comme pour l'élève."""
    _limit(_consent_limiter, _ip(request), CONSENT_PER_IP_PER_HOUR, ONE_HOUR)
    consent = coaching_bookings.consent_by_token(conn, token)
    if consent is None or consent["booking_id"] is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Lien invalide")
    booking = coaching_bookings.get_booking(conn, consent["booking_id"])
    if booking is not None and booking["status"] in (*PENDING_STATUSES, "expired"):
        try:
            notify(background, conn, coaching_bookings.sync_from_return(conn, booking, session_id))
        except stripe.StripeError as error:
            logger.warning("Coaching : relecture de la session impossible : %s", error)
    return _consent_view(conn, token)


# --- Webhook Stripe Connect -----------------------------------------------------------------


@router.post("/stripe/webhook", include_in_schema=False)
async def stripe_webhook(
    request: Request, background: BackgroundTasks, conn: Conn
) -> dict[str, Any]:
    """
    Endpoint Connect unique. Signature invalide : 400, rien modifié, trace dans les logs.
    Événement déjà traité : 200 sans effet. Un événement non géré : 200, ignoré.
    """
    _limit(_webhook_limiter, _ip(request), WEBHOOK_PER_IP_PER_MINUTE, 60)
    payload = await request.body()
    if not stripe.verify_signature(
        payload, request.headers.get("stripe-signature"), settings.stripe_connect_webhook_secret
    ):
        logger.warning(
            "Coaching : webhook Stripe refusé (signature invalide) depuis %s", _ip(request)
        )
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Signature invalide")
    try:
        event = json.loads(payload)
        event_id = str(event["id"])
    except (ValueError, KeyError, TypeError) as error:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Événement illisible") from error
    if event.get("type") not in coaching_stripe.HANDLED_EVENTS:
        return {"received": True, "ignored": True}
    if not coaching_stripe.record_event(conn, event):
        return {"received": True, "duplicate": True}
    try:
        outcome = coaching_stripe.handle_event(conn, event)
    except Exception:
        conn.rollback()
        logger.exception("Coaching : traitement de l'événement %s impossible", event_id)
        raise
    coaching_stripe.mark_processed(conn, event_id)
    notify(background, conn, outcome.notices)
    alert(background, outcome.alerts)
    return {"received": True}
