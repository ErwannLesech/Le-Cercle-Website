"""
Espace coach (`/api/coaching/coach`) : profil, offres, agenda, paiements Stripe, séances et
statistiques. Réservé au compte qui a un profil de coach (créé par l'administration), même en
brouillon, et indépendant de `COACHING_PUBLIC` : un coach prépare son profil avant l'ouverture.
"""

from datetime import date, timedelta
from typing import Annotated, Any
from uuid import UUID

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    HTTPException,
    Query,
    Request,
    UploadFile,
    status,
)

from app.api.coaching_common import (
    alert,
    base_url,
    booking_for_coach,
    notify,
    offer_out,
    private_coach,
    reference_out,
    step_out,
)
from app.api.deps import Conn, MemberUser
from app.core.config import settings
from app.core.request_limit import SlidingWindowLimiter
from app.models.coaching import (
    CancelIn,
    CloseIn,
    ClosePeriodIn,
    MethodStepsIn,
    OfferIn,
    OpenSlotIn,
    ProfileIn,
    ReferencesIn,
    ReportIn,
    WeeklyIn,
)
from app.services import coaching, coaching_bookings, coaching_stripe, media
from app.services import coaching_stripe_api as stripe
from app.services.coaching import CoachingError
from app.services.coaching_rules import PAID_STATUSES, monday_of, zone

router = APIRouter(prefix="/api/coaching/coach", tags=["coaching : espace coach"])

ONE_HOUR = 3600
UPLOADS_PER_HOUR = 20
_upload_limiter = SlidingWindowLimiter(ONE_HOUR)


def require_coach(user: MemberUser, conn: Conn) -> dict[str, Any]:
    coach = coaching.get_by_user(conn, user["id"])
    if coach is None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Tu n'as pas de profil de coach.")
    return coach


CoachProfile = Annotated[dict[str, Any], Depends(require_coach)]


def _stripe_unavailable(error: stripe.StripeError) -> CoachingError:
    if isinstance(error, stripe.StripeNotConfigured):
        return CoachingError(
            "Les paiements ne sont pas encore configurés sur le site.",
            code="stripe_not_configured",
            status=503,
        )
    return CoachingError(f"Stripe : {error}", code="stripe_error", status=502)


def _me(conn: Conn, coach: dict[str, Any]) -> dict[str, Any]:
    cfg = coaching.get_settings(conn)
    return {
        "coach": private_coach(coach, missing=coaching.readiness(conn, coach)),
        "bookable": coaching.is_bookable(coach),
        "references": [
            {**reference_out(r), "verified_at": r["verified_at"]}
            for r in coaching.list_references(conn, coach["id"])
        ],
        "method_steps": [step_out(s) for s in coaching.list_method_steps(conn, coach["id"])],
        "offers": [offer_out(o) for o in coaching.list_offers(conn, coach["id"])],
        "settings": {
            "commission_bps": cfg["commission_bps"],
            "min_price_cents": cfg["min_price_cents"],
            "max_price_cents": cfg["max_price_cents"],
            "refund_deadline_hours": cfg["refund_deadline_hours"],
            "booking_horizon_days": cfg["booking_horizon_days"],
            "min_notice_hours": cfg["min_notice_hours"],
        },
        "stripe_configured": settings.stripe_configured,
    }


@router.get("/me")
def coach_me(conn: Conn, coach: CoachProfile) -> dict[str, Any]:
    return _me(conn, coach)


@router.put("/me")
def update_me(data: ProfileIn, conn: Conn, coach: CoachProfile) -> dict[str, Any]:
    updated = coaching.update_profile(conn, coach["id"], data.model_dump())
    return _me(conn, updated)


@router.put("/me/references")
def update_references(data: ReferencesIn, conn: Conn, coach: CoachProfile) -> dict[str, Any]:
    coaching.replace_references(conn, coach["id"], [r.model_dump() for r in data.references])
    return _me(conn, coach)


@router.put("/me/method")
def update_method(data: MethodStepsIn, conn: Conn, coach: CoachProfile) -> dict[str, Any]:
    coaching.replace_method_steps(conn, coach["id"], [s.model_dump() for s in data.steps])
    return _me(conn, coach)


@router.post("/me/submit")
def submit(conn: Conn, coach: CoachProfile) -> dict[str, Any]:
    return _me(conn, coaching.submit_for_review(conn, coach))


@router.post("/media", status_code=status.HTTP_201_CREATED)
async def upload(file: Annotated[UploadFile, File()], coach: CoachProfile) -> dict[str, str]:
    """Photo et bannière du coach : mêmes contrôles et même stockage que l'administration."""
    if not _upload_limiter.allow(str(coach["id"]), UPLOADS_PER_HOUR):
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "Trop d'images importées en peu de temps. Réessaie plus tard.",
            headers={"Retry-After": str(ONE_HOUR)},
        )
    try:
        url = await media.save_upload(file)
    except media.UploadTooLarge as error:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, str(error)) from error
    except media.UploadRejected as error:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(error)) from error
    return {"url": url}


# --- Offres ---------------------------------------------------------------------------------


@router.post("/offers", status_code=status.HTTP_201_CREATED)
def create_offer(data: OfferIn, conn: Conn, coach: CoachProfile) -> dict[str, Any]:
    return offer_out(coaching.create_offer(conn, coach["id"], data.model_dump()))


@router.put("/offers/{offer_id}")
def update_offer(offer_id: UUID, data: OfferIn, conn: Conn, coach: CoachProfile) -> dict[str, Any]:
    return offer_out(coaching.update_offer(conn, coach["id"], offer_id, data.model_dump()))


@router.delete("/offers/{offer_id}")
def delete_offer(offer_id: UUID, conn: Conn, coach: CoachProfile) -> dict[str, bool]:
    return {"deleted": coaching.delete_offer(conn, coach["id"], offer_id)}


# --- Agenda ---------------------------------------------------------------------------------


def _availability(conn: Conn, coach: dict[str, Any]) -> dict[str, Any]:
    today = coaching.utcnow().astimezone(zone(coach["timezone"])).date()
    return {
        "timezone": coach["timezone"],
        "weekly": coaching.list_weekly(conn, coach["id"]),
        "exceptions": coaching.list_exceptions(conn, coach["id"], since=today),
        "locked": coaching.locked_cells(conn, coach),
    }


@router.get("/availability")
def get_availability(conn: Conn, coach: CoachProfile) -> dict[str, Any]:
    return _availability(conn, coach)


@router.put("/availability/weekly")
def put_weekly(data: WeeklyIn, conn: Conn, coach: CoachProfile) -> dict[str, Any]:
    coaching.replace_weekly(conn, coach, [slot.model_dump() for slot in data.slots])
    return _availability(conn, coach)


@router.post("/availability/close")
def close_period(data: ClosePeriodIn, conn: Conn, coach: CoachProfile) -> dict[str, Any]:
    start = data.start_local if data.start_local is not None else 0
    end = data.end_local if data.end_local is not None else 1440
    days = []
    day = data.from_date
    while day <= data.to_date:
        # Heures précisées : elles valent pour le premier et le dernier jour, les jours entre
        # les deux sont fermés en entier (« du lundi 14 h au mercredi 10 h »).
        first, last = day == data.from_date, day == data.to_date
        day_start = start if first else 0
        day_end = end if last else 1440
        if day_start < day_end:
            days.append((day, day_start, day_end))
        day += timedelta(days=1)
    coaching.add_exceptions(conn, coach, "closed", days)
    return _availability(conn, coach)


@router.post("/availability/open")
def open_slot(data: OpenSlotIn, conn: Conn, coach: CoachProfile) -> dict[str, Any]:
    if data.start_local >= data.end_local:
        raise CoachingError("La fin doit suivre le début.")
    coaching.add_exceptions(
        conn, coach, "open", [(data.date_local, data.start_local, data.end_local)]
    )
    return _availability(conn, coach)


@router.delete("/availability/exceptions/{exception_id}")
def remove_exception(exception_id: UUID, conn: Conn, coach: CoachProfile) -> dict[str, Any]:
    coaching.delete_exception(conn, coach, exception_id)
    return _availability(conn, coach)


@router.get("/calendar")
def preview_calendar(
    conn: Conn,
    coach: CoachProfile,
    week: Annotated[date | None, Query()] = None,
    offer_id: Annotated[UUID | None, Query()] = None,
    tz: Annotated[str | None, Query(max_length=64)] = None,
) -> dict[str, Any]:
    """Aperçu « vue élève » de la semaine, même si le profil n'est pas encore public."""
    offer = coaching.get_offer(conn, offer_id) if offer_id else None
    if offer is not None and offer["coach_id"] != coach["id"]:
        offer = None
    result = coaching.calendar(
        conn,
        coach,
        monday=monday_of(week or coaching.utcnow().date()),
        viewer_tz=tz,
        offer=offer,
        viewer_id=None,
    )
    if offer is not None and not result["starts"]:
        # Aperçu même si le coach n'est pas encore réservable : départs théoriques.
        preview = {
            **coach,
            "status": "active",
            "charges_enabled": True,
            "siret": coach["siret"] or "-",
        }
        result["starts"] = coaching.calendar(
            conn,
            preview,
            monday=monday_of(week or coaching.utcnow().date()),
            viewer_tz=tz,
            offer=offer,
            viewer_id=None,
        )["starts"]
    return result


# --- Paiements Stripe -----------------------------------------------------------------------


@router.post("/stripe/onboarding")
def stripe_onboarding(request: Request, conn: Conn, coach: CoachProfile) -> dict[str, str]:
    """« Configurer mes paiements » : lien d'inscription Stripe (compte créé au besoin)."""
    try:
        return {"url": coaching_stripe.onboarding_link(conn, coach, base_url=base_url(request))}
    except stripe.StripeError as error:
        raise _stripe_unavailable(error) from error


@router.post("/stripe/refresh")
def stripe_refresh(background: BackgroundTasks, conn: Conn, coach: CoachProfile) -> dict[str, Any]:
    """Retour d'inscription : relit l'état du compte chez Stripe."""
    try:
        refreshed, alerts = coaching_stripe.refresh_account(conn, coach)
    except stripe.StripeError as error:
        raise _stripe_unavailable(error) from error
    alert(background, alerts)
    return _me(conn, refreshed)


@router.post("/stripe/dashboard")
def stripe_dashboard(coach: CoachProfile) -> dict[str, str]:
    """« Ouvrir mon tableau de bord Stripe » (Express)."""
    try:
        return {"url": coaching_stripe.dashboard_link(coach)}
    except stripe.StripeError as error:
        raise _stripe_unavailable(error) from error


@router.get("/payments")
def coach_payments(conn: Conn, coach: CoachProfile) -> list[dict[str, Any]]:
    rows = coaching_bookings.bookings_view(
        conn,
        where="b.coach_id = %(coach)s AND p.id IS NOT NULL",
        params={"coach": coach["id"]},
    )
    result = []
    for row in rows:
        refunds = coaching_bookings.refunds_of(conn, row["payment_id"])
        result.append(
            {
                **booking_for_coach(row),
                "payment_status": row["payment_status"],
                "refunds": [
                    {
                        "amount_cents": r["amount_cents"],
                        "commission_refunded_cents": r["commission_refunded_cents"],
                        "initiated_by": r["initiated_by"],
                        "status": r["status"],
                        "created_at": r["created_at"],
                    }
                    for r in refunds
                ],
            }
        )
    return result


# --- Séances --------------------------------------------------------------------------------


@router.get("/bookings")
def coach_bookings(
    conn: Conn,
    coach: CoachProfile,
    scope: Annotated[str, Query(pattern="^(upcoming|past|all)$")] = "upcoming",
) -> list[dict[str, Any]]:
    where = "b.coach_id = %(coach)s AND b.status <> 'expired'"
    order = "b.starts_at DESC"
    if scope == "upcoming":
        where += " AND b.ends_at > now() AND b.status IN ('confirmed', 'pending_payment', 'pending_parent')"
        order = "b.starts_at"
    elif scope == "past":
        where += " AND (b.ends_at <= now() OR b.status NOT IN ('confirmed', 'pending_payment', 'pending_parent'))"
    rows = coaching_bookings.bookings_view(
        conn, where=where, params={"coach": coach["id"]}, order=order
    )
    return [booking_for_coach(row) for row in rows]


def _coach_booking(conn: Conn, coach: dict[str, Any], booking_id: UUID) -> dict[str, Any]:
    row = coaching_bookings.booking_detail(conn, booking_id)
    if row is None or row["coach_id"] != coach["id"]:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Séance introuvable")
    return booking_for_coach(row)


@router.post("/bookings/{booking_id}/cancel")
def cancel(
    booking_id: UUID, data: CancelIn, background: BackgroundTasks, conn: Conn, coach: CoachProfile
) -> dict[str, Any]:
    _, notices = coaching_bookings.cancel_by_coach(conn, coach, booking_id, data.reason)
    notify(background, conn, notices)
    return _coach_booking(conn, coach, booking_id)


@router.post("/bookings/{booking_id}/close")
def close(booking_id: UUID, data: CloseIn, conn: Conn, coach: CoachProfile) -> dict[str, Any]:
    coaching_bookings.close_by_coach(
        conn, coach, booking_id, outcome=data.outcome, report=data.report
    )
    return _coach_booking(conn, coach, booking_id)


@router.put("/bookings/{booking_id}/report")
def report(booking_id: UUID, data: ReportIn, conn: Conn, coach: CoachProfile) -> dict[str, Any]:
    coaching_bookings.save_report(conn, coach, booking_id, data.report)
    return _coach_booking(conn, coach, booking_id)


# --- Statistiques ---------------------------------------------------------------------------


@router.get("/stats")
def stats(conn: Conn, coach: CoachProfile) -> dict[str, Any]:
    """Séances et revenus bruts / nets par mois, issus de nos données (pas de Stripe)."""
    rows = conn.execute(
        """
        SELECT to_char(date_trunc('month', b.starts_at AT TIME ZONE %(tz)s), 'YYYY-MM') AS month,
               b.status, b.price_cents, b.coach_net_cents, b.commission_cents,
               COALESCE(r.amount, 0) AS refunded, COALESCE(r.commission, 0) AS commission_back
        FROM bookings b
        JOIN payments p ON p.booking_id = b.id
        LEFT JOIN LATERAL (
            SELECT sum(amount_cents) AS amount, sum(commission_refunded_cents) AS commission
            FROM refunds WHERE payment_id = p.id AND status IN ('pending', 'succeeded')
        ) r ON true
        WHERE b.coach_id = %(coach)s
        ORDER BY month
        """,
        {"coach": coach["id"], "tz": coach["timezone"]},
    ).fetchall()
    months: dict[str, dict[str, int]] = {}
    for row in rows:
        month = months.setdefault(
            row["month"], {"sessions": 0, "gross_cents": 0, "net_cents": 0, "refunded_cents": 0}
        )
        if row["status"] in PAID_STATUSES:
            month["sessions"] += 1
        month["gross_cents"] += row["price_cents"] - row["refunded"]
        month["refunded_cents"] += row["refunded"]
        month["net_cents"] += row["coach_net_cents"] - (row["refunded"] - row["commission_back"])
    counts = conn.execute(
        "SELECT status, count(*) AS n FROM bookings WHERE coach_id = %s GROUP BY status",
        (coach["id"],),
    ).fetchall()
    return {
        "months": [{"month": key, **value} for key, value in sorted(months.items())],
        "by_status": {row["status"]: row["n"] for row in counts},
    }
