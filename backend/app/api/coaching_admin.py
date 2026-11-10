"""
Administration du coaching (`/api/admin/coaching`, permission `coaching`) : coachs, réglages,
séances, paiements, remboursements, litiges, bêta-testeurs, export des revenus, journal et
indicateurs. Toute action est journalisée dans `coaching_audit_log`.
"""

import csv
import io
from datetime import UTC, date, datetime, timedelta
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, HTTPException, Query, Response, status

from app.api.coaching_common import (
    admin_coach_row,
    booking_for_admin,
    notify,
    offer_out,
    private_coach,
    reference_out,
    step_out,
)
from app.api.deps import CoachingAdmin, Conn
from app.core.config import settings
from app.core.permissions import BETA_ROLE
from app.models.coaching import (
    AdminCancelIn,
    BetaIn,
    CoachBadgeIn,
    CoachCreateIn,
    CoachSlugIn,
    CoachStatusIn,
    RefundIn,
    SettingsIn,
    StripeAccountIn,
)
from app.services import coaching, coaching_audit, coaching_bookings, coaching_stripe
from app.services import coaching_stripe_api as stripe
from app.services.coaching import CoachingError

router = APIRouter(prefix="/api/admin/coaching", tags=["coaching : administration"])

# Estimation des frais Stripe d'un paiement par carte européenne (indicateur de marge
# seulement, jamais facturé) : 1,5 % + 0,25 €.
STRIPE_FEE_BPS = 150
STRIPE_FEE_FIXED_CENTS = 25


def _stripe_error(error: stripe.StripeError) -> CoachingError:
    if isinstance(error, stripe.StripeNotConfigured):
        return CoachingError("Stripe n'est pas configuré (STRIPE_SECRET_KEY).", status=503)
    return CoachingError(f"Stripe : {error}", code="stripe_error", status=502)


# --- Réglages -------------------------------------------------------------------------------


@router.get("/settings")
def get_settings(conn: Conn, _: CoachingAdmin) -> dict[str, Any]:
    return {
        **coaching.get_settings(conn),
        "coaching_public": settings.coaching_public,
        "stripe_configured": settings.stripe_configured,
        "stripe_test_mode": settings.stripe_test_mode,
        "webhook_configured": bool(settings.stripe_connect_webhook_secret),
    }


@router.put("/settings")
def put_settings(data: SettingsIn, conn: Conn, admin: CoachingAdmin) -> dict[str, Any]:
    coaching.update_settings(conn, admin, data.model_dump())
    return get_settings(conn, admin)


# --- Comptes du site (création d'un coach, bêta) ------------------------------------------


@router.get("/users")
def search_users(
    conn: Conn, _: CoachingAdmin, q: Annotated[str, Query(min_length=2, max_length=64)]
) -> list[dict[str, Any]]:
    return [
        {
            "id": row["id"],
            "display_name": row["display_name"],
            "avatar_url": row["avatar_url"],
            "is_coach": row["is_coach"],
            "is_beta": row["is_beta"],
        }
        for row in coaching.search_users(conn, q.strip())
    ]


# --- Coachs ---------------------------------------------------------------------------------


@router.get("/coaches")
def list_coaches(conn: Conn, _: CoachingAdmin) -> list[dict[str, Any]]:
    return [admin_coach_row(row) for row in coaching.list_coaches_admin(conn)]


def _coach_detail(conn: Conn, coach_id: UUID) -> dict[str, Any]:
    coach = coaching.get_coach(conn, coach_id)
    if coach is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Coach introuvable")
    user = conn.execute(
        "SELECT display_name, avatar_url FROM users WHERE id = %s", (coach["user_id"],)
    ).fetchone()
    counts = conn.execute(
        "SELECT status, count(*) AS n FROM bookings WHERE coach_id = %s GROUP BY status",
        (coach_id,),
    ).fetchall()
    return {
        "coach": private_coach(coach, missing=coaching.readiness(conn, coach)),
        "user": user,
        "bookable": coaching.is_bookable(coach),
        "stripe_account_id": coach["stripe_account_id"],
        "stripe_dashboard_url": (
            stripe.dashboard_url(coach["stripe_account_id"]) if coach["stripe_account_id"] else None
        ),
        "references": [
            {**reference_out(r), "verified_at": r["verified_at"]}
            for r in coaching.list_references(conn, coach_id)
        ],
        "method_steps": [step_out(s) for s in coaching.list_method_steps(conn, coach_id)],
        "offers": [offer_out(o) for o in coaching.list_offers(conn, coach_id)],
        "bookings_by_status": {row["status"]: row["n"] for row in counts},
    }


@router.post("/coaches", status_code=status.HTTP_201_CREATED)
def create_coach(data: CoachCreateIn, conn: Conn, admin: CoachingAdmin) -> dict[str, Any]:
    """
    Crée le profil (brouillon) d'un compte existant. Si Stripe est configuré, le compte connecté
    est créé tout de suite avec l'e-mail fourni ; en cas d'échec, le profil reste créé et
    l'erreur est renvoyée dans `stripe_error` (relance possible depuis la fiche du coach).
    """
    coach = coaching.create_coach(
        conn, admin, user_id=data.user_id, slug=data.slug, display_name=data.display_name
    )
    stripe_error = None
    if settings.stripe_configured:
        try:
            coaching_stripe.create_account(conn, coach, email=data.email, actor=admin)
        except stripe.StripeError as error:
            stripe_error = str(error)
    return {**_coach_detail(conn, coach["id"]), "stripe_error": stripe_error}


@router.get("/coaches/{coach_id}")
def get_coach(coach_id: UUID, conn: Conn, _: CoachingAdmin) -> dict[str, Any]:
    return _coach_detail(conn, coach_id)


@router.put("/coaches/{coach_id}/status")
def set_status(
    coach_id: UUID, data: CoachStatusIn, conn: Conn, admin: CoachingAdmin
) -> dict[str, Any]:
    coaching.set_status(conn, admin, coach_id, data.status, data.reason)
    return _coach_detail(conn, coach_id)


@router.put("/coaches/{coach_id}/badge")
def set_badge(
    coach_id: UUID, data: CoachBadgeIn, conn: Conn, admin: CoachingAdmin
) -> dict[str, Any]:
    coaching.set_badge(conn, admin, coach_id, data.member_badge)
    return _coach_detail(conn, coach_id)


@router.put("/coaches/{coach_id}/slug")
def set_slug(coach_id: UUID, data: CoachSlugIn, conn: Conn, admin: CoachingAdmin) -> dict[str, Any]:
    coaching.set_slug(conn, admin, coach_id, data.slug)
    return _coach_detail(conn, coach_id)


@router.post("/coaches/{coach_id}/references/{reference_id}/verify")
def verify_reference(
    coach_id: UUID, reference_id: UUID, conn: Conn, admin: CoachingAdmin
) -> dict[str, Any]:
    coaching.verify_reference(conn, admin, coach_id, reference_id, True)
    return _coach_detail(conn, coach_id)


@router.delete("/coaches/{coach_id}/references/{reference_id}/verify")
def unverify_reference(
    coach_id: UUID, reference_id: UUID, conn: Conn, admin: CoachingAdmin
) -> dict[str, Any]:
    coaching.verify_reference(conn, admin, coach_id, reference_id, False)
    return _coach_detail(conn, coach_id)


@router.post("/coaches/{coach_id}/stripe-account")
def create_stripe_account(
    coach_id: UUID, data: StripeAccountIn, conn: Conn, admin: CoachingAdmin
) -> dict[str, Any]:
    coach = coaching.get_coach(conn, coach_id)
    if coach is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Coach introuvable")
    try:
        coaching_stripe.create_account(conn, coach, email=data.email, actor=admin)
    except stripe.StripeError as error:
        raise _stripe_error(error) from error
    return _coach_detail(conn, coach_id)


@router.post("/coaches/{coach_id}/stripe-refresh")
def refresh_stripe(
    coach_id: UUID, background: BackgroundTasks, conn: Conn, _: CoachingAdmin
) -> dict[str, Any]:
    coach = coaching.get_coach(conn, coach_id)
    if coach is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Coach introuvable")
    try:
        coaching_stripe.refresh_account(conn, coach)
    except stripe.StripeError as error:
        raise _stripe_error(error) from error
    return _coach_detail(conn, coach_id)


# --- Séances --------------------------------------------------------------------------------


@router.get("/bookings")
def list_bookings(
    conn: Conn,
    _: CoachingAdmin,
    status_filter: Annotated[str | None, Query(alias="status", max_length=40)] = None,
    coach_id: UUID | None = None,
    since: date | None = None,
    until: date | None = None,
    q: Annotated[str | None, Query(max_length=64)] = None,
    reported: bool = False,
) -> list[dict[str, Any]]:
    where = ["true"]
    params: dict[str, Any] = {}
    if status_filter == "cancelled":
        where.append("b.status LIKE 'cancelled%%'")
    elif status_filter == "pending":
        where.append("b.status IN ('pending_payment', 'pending_parent')")
    elif status_filter == "to_close":
        where.append("b.status = 'confirmed' AND b.starts_at < now()")
    elif status_filter:
        where.append("b.status = %(status)s")
        params["status"] = status_filter
    if coach_id:
        where.append("b.coach_id = %(coach)s")
        params["coach"] = coach_id
    if since:
        where.append("b.starts_at >= %(since)s")
        params["since"] = datetime.combine(since, datetime.min.time(), tzinfo=UTC)
    if until:
        where.append("b.starts_at < %(until)s")
        params["until"] = datetime.combine(
            until + timedelta(days=1), datetime.min.time(), tzinfo=UTC
        )
    if q:
        where.append("(u.display_name ILIKE %(q)s OR c.display_name ILIKE %(q)s)")
        params["q"] = f"%{q.replace('%', '').replace('_', '')}%"
    if reported:
        where.append("b.no_show_reported_at IS NOT NULL AND b.status <> 'no_show_coach'")
    rows = coaching_bookings.bookings_view(
        conn, where=" AND ".join(where), params=params, limit=300
    )
    return [booking_for_admin(row) for row in rows]


def _admin_booking(conn: Conn, booking_id: UUID) -> dict[str, Any]:
    row = coaching_bookings.booking_detail(conn, booking_id)
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Séance introuvable")
    return {
        **booking_for_admin(row),
        "refunds": coaching_bookings.refunds_of(conn, row["payment_id"]),
    }


@router.get("/bookings/{booking_id}")
def get_booking(booking_id: UUID, conn: Conn, _: CoachingAdmin) -> dict[str, Any]:
    return _admin_booking(conn, booking_id)


@router.post("/bookings/{booking_id}/cancel")
def cancel_booking(
    booking_id: UUID,
    data: AdminCancelIn,
    background: BackgroundTasks,
    conn: Conn,
    admin: CoachingAdmin,
) -> dict[str, Any]:
    _, notices = coaching_bookings.cancel_by_admin(
        conn, admin, booking_id, amount_cents=data.amount_cents, reason=data.reason
    )
    notify(background, conn, notices)
    return _admin_booking(conn, booking_id)


@router.post("/bookings/{booking_id}/no-show-coach")
def validate_no_show(
    booking_id: UUID, background: BackgroundTasks, conn: Conn, admin: CoachingAdmin
) -> dict[str, Any]:
    _, notices = coaching_bookings.validate_coach_no_show(conn, admin, booking_id)
    notify(background, conn, notices)
    return _admin_booking(conn, booking_id)


@router.post("/bookings/{booking_id}/close")
def close_booking(booking_id: UUID, conn: Conn, admin: CoachingAdmin) -> dict[str, Any]:
    coaching_bookings.close_by_coach(
        conn, None, booking_id, outcome="completed", report=None, actor=admin
    )
    return _admin_booking(conn, booking_id)


@router.get("/bookings/{booking_id}/evidence")
def booking_evidence(booking_id: UUID, conn: Conn, admin: CoachingAdmin) -> dict[str, Any]:
    """Export de preuves (litige) ; la consultation elle-même est journalisée."""
    data = coaching_bookings.evidence(conn, booking_id)
    coaching_audit.record(conn, admin, "booking.evidence", "booking", booking_id)
    conn.commit()
    return data


# --- Paiements et litiges -------------------------------------------------------------------


@router.get("/payments")
def list_payments(
    conn: Conn,
    _: CoachingAdmin,
    status_filter: Annotated[str | None, Query(alias="status", max_length=30)] = None,
) -> list[dict[str, Any]]:
    params: dict[str, Any] = {}
    where = "true"
    if status_filter:
        where = "p.status = %(status)s"
        params["status"] = status_filter
    rows = conn.execute(
        f"""
        SELECT p.id, p.booking_id, p.stripe_account_id, p.payment_intent_id, p.charge_id,
               p.amount_cents, p.commission_cents, p.amount_refunded_cents, p.status,
               p.created_at, b.starts_at, b.status AS booking_status, b.payer_kind,
               c.display_name AS coach_name, u.display_name AS student_name,
               o.title AS offer_title
        FROM payments p
        JOIN bookings b ON b.id = p.booking_id
        JOIN coaches c ON c.id = b.coach_id
        JOIN users u ON u.id = b.student_id
        JOIN coach_offers o ON o.id = b.offer_id
        WHERE {where}
        ORDER BY p.created_at DESC LIMIT 300
        """,
        params,
    ).fetchall()
    return [
        {
            **row,
            "refunds": coaching_bookings.refunds_of(conn, row["id"]),
            "stripe_url": stripe.dashboard_url(row["stripe_account_id"], row["payment_intent_id"]),
        }
        for row in rows
    ]


@router.post("/payments/{payment_id}/refund")
def refund(
    payment_id: UUID,
    data: RefundIn,
    background: BackgroundTasks,
    conn: Conn,
    admin: CoachingAdmin,
) -> dict[str, Any]:
    result, notices = coaching_bookings.admin_refund(
        conn, admin, payment_id, amount_cents=data.amount_cents, reason=data.reason
    )
    notify(background, conn, notices)
    return result


@router.post("/refunds/{refund_id}/retry")
def retry_refund(refund_id: UUID, conn: Conn, admin: CoachingAdmin) -> dict[str, Any]:
    return coaching_bookings.retry_refund(conn, admin, refund_id)


@router.get("/disputes")
def list_disputes(conn: Conn, _: CoachingAdmin) -> list[dict[str, Any]]:
    rows = conn.execute(
        """
        SELECT d.id, d.stripe_dispute_id, d.stripe_account_id, d.amount_cents, d.reason,
               d.status, d.evidence_due_by, d.created_at, d.updated_at, p.booking_id,
               c.display_name AS coach_name, u.display_name AS student_name
        FROM disputes d
        LEFT JOIN payments p ON p.id = d.payment_id
        LEFT JOIN bookings b ON b.id = p.booking_id
        LEFT JOIN coaches c ON c.id = b.coach_id
        LEFT JOIN users u ON u.id = b.student_id
        ORDER BY d.created_at DESC LIMIT 200
        """
    ).fetchall()
    return [{**row, "stripe_url": stripe.dashboard_url(row["stripe_account_id"])} for row in rows]


# --- Bêta-testeurs --------------------------------------------------------------------------


@router.get("/beta")
def list_beta(conn: Conn, _: CoachingAdmin) -> list[dict[str, Any]]:
    return conn.execute(
        """
        SELECT u.id, u.display_name, u.avatar_url
        FROM users u
        WHERE EXISTS (SELECT 1 FROM players p WHERE p.discord_id = u.discord_id
                      AND %s = ANY(p.admin_roles))
        ORDER BY lower(u.display_name)
        """,
        (BETA_ROLE,),
    ).fetchall()


def _set_beta(conn: Conn, admin: dict[str, Any], user_id: UUID, enabled: bool) -> None:
    from app.services import teams  # import local : évite un cycle au chargement

    user = conn.execute(
        "SELECT id, discord_id, display_name FROM users WHERE id = %s", (user_id,)
    ).fetchone()
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Compte introuvable")
    teams.get_or_create_player_by_discord(
        conn, user["discord_id"], default_handle=user["display_name"]
    )
    sheet = conn.execute(
        "SELECT id, admin_roles FROM players WHERE discord_id = %s ORDER BY created_at LIMIT 1",
        (user["discord_id"],),
    ).fetchone()
    assert sheet is not None
    roles = [r for r in (sheet["admin_roles"] or []) if r != BETA_ROLE]
    if enabled:
        roles.append(BETA_ROLE)
    conn.execute("UPDATE players SET admin_roles = %s WHERE id = %s", (roles, sheet["id"]))
    coaching_audit.record(
        conn,
        admin,
        "beta.add" if enabled else "beta.remove",
        "user",
        user_id,
        after={"user": user["display_name"]},
    )
    conn.commit()


@router.post("/beta", status_code=status.HTTP_201_CREATED)
def add_beta(data: BetaIn, conn: Conn, admin: CoachingAdmin) -> list[dict[str, Any]]:
    _set_beta(conn, admin, data.user_id, True)
    return list_beta(conn, admin)


@router.delete("/beta/{user_id}")
def remove_beta(user_id: UUID, conn: Conn, admin: CoachingAdmin) -> list[dict[str, Any]]:
    _set_beta(conn, admin, user_id, False)
    return list_beta(conn, admin)


# --- Journal, indicateurs, export -----------------------------------------------------------


@router.get("/audit")
def audit_log(
    conn: Conn,
    _: CoachingAdmin,
    q: Annotated[str | None, Query(max_length=100)] = None,
    page: Annotated[int, Query(ge=1, le=1000)] = 1,
) -> dict[str, Any]:
    rows, total = coaching_audit.list_entries(conn, query=q, limit=50, offset=(page - 1) * 50)
    return {"items": rows, "total": total, "page": page, "page_size": 50}


def _period(since: date | None, until: date | None) -> tuple[datetime, datetime]:
    today = coaching.utcnow().date()
    start = since or date(today.year, 1, 1)
    end = (until or today) + timedelta(days=1)
    return (
        datetime.combine(start, datetime.min.time(), tzinfo=UTC),
        datetime.combine(end, datetime.min.time(), tzinfo=UTC),
    )


@router.get("/indicators")
def indicators(
    conn: Conn, _: CoachingAdmin, since: date | None = None, until: date | None = None
) -> dict[str, Any]:
    start, end = _period(since, until)
    by_status = {
        row["status"]: row["n"]
        for row in conn.execute(
            "SELECT status, count(*) AS n FROM bookings WHERE created_at >= %s AND created_at < %s "
            "GROUP BY status",
            (start, end),
        ).fetchall()
    }
    money = conn.execute(
        """
        SELECT count(*) AS payments, COALESCE(sum(p.amount_cents), 0) AS gross,
               COALESCE(sum(p.commission_cents), 0) AS commission,
               COALESCE(sum(r.amount), 0) AS refunded, COALESCE(sum(r.commission), 0) AS commission_back
        FROM payments p
        LEFT JOIN LATERAL (
            SELECT sum(amount_cents) AS amount, sum(commission_refunded_cents) AS commission
            FROM refunds WHERE payment_id = p.id AND status IN ('pending', 'succeeded')
        ) r ON true
        WHERE p.created_at >= %s AND p.created_at < %s
        """,
        (start, end),
    ).fetchone()
    assert money is not None
    paid = sum(
        by_status.get(s, 0) for s in ("confirmed", "completed", "no_show_student", "no_show_coach")
    )
    cancelled = sum(n for s, n in by_status.items() if s.startswith("cancelled"))
    fees = (
        money["payments"] * STRIPE_FEE_FIXED_CENTS
        + (money["gross"] * STRIPE_FEE_BPS + 5000) // 10000
    )
    net_commission = money["commission"] - money["commission_back"]
    return {
        "since": start.date(),
        "until": (end - timedelta(days=1)).date(),
        "bookings_by_status": by_status,
        "sessions_paid": paid,
        "cancellation_rate": round(cancelled / (paid + cancelled), 4) if paid + cancelled else 0,
        "payments": money["payments"],
        "gross_cents": money["gross"],
        "refunded_cents": money["refunded"],
        "commission_cents": net_commission,
        "estimated_stripe_fees_cents": fees,
        "estimated_margin_cents": net_commission - fees,
    }


@router.get("/export.csv")
def export_revenue(
    conn: Conn, admin: CoachingAdmin, since: date | None = None, until: date | None = None
) -> Response:
    """
    Revenus par coach et par trimestre (base DAC7) : nombre de transactions, montant brut,
    remboursements, commission nette. Montants en euros, séparateur « ; » (tableur français).
    """
    start, end = _period(since, until)
    rows = conn.execute(
        """
        SELECT c.display_name, c.slug, c.siret,
               to_char(date_trunc('quarter', p.created_at AT TIME ZONE 'Europe/Paris'), 'YYYY')
                   || '-T' || to_char(p.created_at AT TIME ZONE 'Europe/Paris', 'Q') AS quarter,
               count(*) AS transactions, sum(p.amount_cents) AS gross,
               sum(COALESCE(r.amount, 0)) AS refunded,
               sum(p.commission_cents - COALESCE(r.commission, 0)) AS commission
        FROM payments p
        JOIN bookings b ON b.id = p.booking_id
        JOIN coaches c ON c.id = b.coach_id
        LEFT JOIN LATERAL (
            SELECT sum(amount_cents) AS amount, sum(commission_refunded_cents) AS commission
            FROM refunds WHERE payment_id = p.id AND status IN ('pending', 'succeeded')
        ) r ON true
        WHERE p.created_at >= %s AND p.created_at < %s
        GROUP BY c.id, c.display_name, c.slug, c.siret, quarter
        ORDER BY lower(c.display_name), quarter
        """,
        (start, end),
    ).fetchall()
    buffer = io.StringIO()
    writer = csv.writer(buffer, delimiter=";")
    writer.writerow(
        [
            "Coach",
            "Adresse",
            "SIRET",
            "Trimestre",
            "Transactions",
            "Montant brut (EUR)",
            "Remboursé (EUR)",
            "Commission nette (EUR)",
        ]
    )
    for row in rows:
        writer.writerow(
            [
                row["display_name"],
                row["slug"],
                row["siret"] or "",
                row["quarter"],
                row["transactions"],
                f"{row['gross'] / 100:.2f}".replace(".", ","),
                f"{row['refunded'] / 100:.2f}".replace(".", ","),
                f"{row['commission'] / 100:.2f}".replace(".", ","),
            ]
        )
    coaching_audit.record(
        conn, admin, "export.revenue", "export", after={"since": start.date(), "until": end.date()}
    )
    conn.commit()
    filename = f"coaching-revenus-{start.date()}-{(end - timedelta(days=1)).date()}.csv"
    return Response(
        "﻿" + buffer.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
