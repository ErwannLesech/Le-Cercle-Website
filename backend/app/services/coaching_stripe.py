"""
Stripe Connect côté métier : compte connecté de chaque coach et événements du webhook
(cahier des charges, sections 5.2, 5.8 et 5.9).

Le webhook est l'endpoint CONNECT unique `POST /api/coaching/stripe/webhook` (app/api/coaching.py) :
il vérifie la signature, enregistre l'événement (`stripe_events`, idempotence) puis appelle
`handle_event`. Les traitements sont courts, transactionnels et idempotents ; les notifications
partent après validation.
"""

import logging
from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

import psycopg
from psycopg.types.json import Jsonb

from app.services import coaching, coaching_audit
from app.services import coaching_stripe_api as stripe
from app.services.coaching import CoachingError
from app.services.coaching_bookings import (
    Notice,
    _refresh_payment_status,
    confirm_from_session,
    handle_charge_refunded,
    handle_session_expired,
)

logger = logging.getLogger("uvicorn.error")

HANDLED_EVENTS = (
    "checkout.session.completed",
    "checkout.session.expired",
    "charge.refunded",
    "charge.dispute.created",
    "charge.dispute.updated",
    "charge.dispute.closed",
    "account.updated",
    "payout.failed",
)


@dataclass
class EventOutcome:
    notices: list[Notice] = field(default_factory=list)
    alerts: list[str] = field(default_factory=list)


# --- Compte connecté d'un coach ------------------------------------------------------------


def create_account(
    conn: psycopg.Connection,
    coach: Mapping[str, Any],
    *,
    email: str | None,
    actor: Mapping[str, Any] | None,
) -> dict[str, Any]:
    """
    Crée le compte Express du coach (propriétés `controller`, frais payés par la plateforme).
    Verrou sur la ligne du coach : deux clics ne créent jamais deux comptes.
    """
    locked = conn.execute(
        "SELECT stripe_account_id FROM coaches WHERE id = %s FOR UPDATE", (coach["id"],)
    ).fetchone()
    if locked and locked["stripe_account_id"]:
        conn.rollback()
        refreshed = coaching.get_coach(conn, coach["id"])
        assert refreshed is not None
        return refreshed
    try:
        account = stripe.create_account(str(coach["id"]), email)
    except stripe.StripeError:
        conn.rollback()
        raise
    conn.execute(
        "UPDATE coaches SET stripe_account_id = %s, updated_at = now() WHERE id = %s",
        (account["id"], coach["id"]),
    )
    _store_account(conn, account)
    coaching_audit.record(
        conn,
        actor,
        "stripe_account.create",
        "coach",
        coach["id"],
        after={"stripe_account_id": account["id"]},
        actor_label=None if actor else coach["display_name"],
    )
    conn.commit()
    refreshed = coaching.get_coach(conn, coach["id"])
    assert refreshed is not None
    return refreshed


def onboarding_link(conn: psycopg.Connection, coach: Mapping[str, Any], *, base_url: str) -> str:
    """Lien d'inscription Stripe (créé avec le compte s'il n'existe pas encore)."""
    if not coach["stripe_account_id"]:
        coach = create_account(conn, coach, email=None, actor=None)
    link = stripe.create_account_link(
        coach["stripe_account_id"],
        refresh_url=f"{base_url}/coaching/espace?onglet=paiements&stripe=relance",
        return_url=f"{base_url}/coaching/espace?onglet=paiements&stripe=retour",
    )
    return str(link["url"])


def dashboard_link(coach: Mapping[str, Any]) -> str:
    if not coach["stripe_account_id"]:
        raise CoachingError("Configure d'abord tes paiements.", code="no_account", status=409)
    return str(stripe.create_login_link(coach["stripe_account_id"])["url"])


def _store_account(
    conn: psycopg.Connection, account: Mapping[str, Any]
) -> tuple[bool, bool] | None:
    """Enregistre l'état du compte ; renvoie (charges avant, charges après) si le coach existe."""
    previous = conn.execute(
        "SELECT charges_enabled FROM coaches WHERE stripe_account_id = %s", (account.get("id"),)
    ).fetchone()
    if previous is None:
        return None
    requirements = account.get("requirements") or {}
    due = requirements.get("currently_due") or []
    charges = bool(account.get("charges_enabled"))
    conn.execute(
        """
        UPDATE coaches SET charges_enabled = %s, payouts_enabled = %s, details_submitted = %s,
               requirements_due = %s, updated_at = now()
        WHERE stripe_account_id = %s
        """,
        (
            charges,
            bool(account.get("payouts_enabled")),
            bool(account.get("details_submitted")),
            Jsonb([str(item) for item in due][:50]),
            account.get("id"),
        ),
    )
    return previous["charges_enabled"], charges


def refresh_account(
    conn: psycopg.Connection, coach: Mapping[str, Any]
) -> tuple[dict[str, Any], list[str]]:
    """Relit le compte chez Stripe (retour d'inscription) ; alertes éventuelles."""
    if not coach["stripe_account_id"]:
        return dict(coach), []
    account = stripe.retrieve_account(coach["stripe_account_id"])
    change = _store_account(conn, account)
    conn.commit()
    refreshed = coaching.get_coach(conn, coach["id"])
    assert refreshed is not None
    alerts = []
    if change and change[0] and not change[1]:
        alerts.append(f"Le compte Stripe de {coach['display_name']} ne peut plus encaisser.")
    return refreshed, alerts


# --- Webhook -------------------------------------------------------------------------------


def record_event(conn: psycopg.Connection, event: Mapping[str, Any]) -> bool:
    """
    Enregistre l'événement (validé tout de suite : un traitement qui échoue ensuite le laisse
    sans `processed_at`, et Stripe le renverra) ; faux s'il a déjà été traité.
    """
    inserted = conn.execute(
        """
        INSERT INTO stripe_events (stripe_event_id, type, account) VALUES (%s, %s, %s)
        ON CONFLICT (stripe_event_id) DO NOTHING RETURNING id
        """,
        (event["id"], str(event.get("type"))[:80], event.get("account")),
    ).fetchone()
    conn.commit()
    if inserted:
        return True
    row = conn.execute(
        "SELECT processed_at FROM stripe_events WHERE stripe_event_id = %s", (event["id"],)
    ).fetchone()
    # Traitement interrompu la première fois (ligne sans `processed_at`) : on le rejoue, les
    # traitements étant idempotents.
    return row is not None and row["processed_at"] is None


def mark_processed(conn: psycopg.Connection, event_id: str) -> None:
    conn.execute(
        "UPDATE stripe_events SET processed_at = now() WHERE stripe_event_id = %s", (event_id,)
    )
    conn.commit()


def handle_event(conn: psycopg.Connection, event: Mapping[str, Any]) -> EventOutcome:
    kind = str(event.get("type"))
    obj = (event.get("data") or {}).get("object") or {}
    account = event.get("account")
    outcome = EventOutcome()
    if kind == "checkout.session.completed":
        session = obj
        if obj.get("payment_status") == "paid" and account and obj.get("id"):
            try:  # identifiants de charge et de commission (session développée)
                session = stripe.retrieve_checkout_session(obj["id"], account=account)
            except stripe.StripeError as error:
                logger.warning("Coaching : session %s non relue (%s)", obj.get("id"), error)
        outcome.notices += confirm_from_session(conn, session, account=account)
    elif kind == "checkout.session.expired":
        handle_session_expired(conn, obj)
    elif kind == "charge.refunded":
        outcome.notices += handle_charge_refunded(conn, obj)
    elif kind.startswith("charge.dispute."):
        outcome.alerts += _handle_dispute(conn, kind, obj, account)
    elif kind == "account.updated":
        coach = coaching.get_by_account(conn, str(obj.get("id")))
        change = _store_account(conn, obj)
        conn.commit()
        if coach and change and change[0] and not change[1]:
            outcome.alerts.append(
                f"Le compte Stripe de {coach['display_name']} ne peut plus encaisser "
                f"(à vérifier : {', '.join((obj.get('requirements') or {}).get('currently_due') or []) or 'motif inconnu'})."
            )
    elif kind == "payout.failed":
        coach = coaching.get_by_account(conn, str(account)) if account else None
        amount = int(obj.get("amount") or 0)
        outcome.alerts.append(
            f"Versement échoué pour {coach['display_name'] if coach else account} "
            f"({amount / 100:.2f} €) : {obj.get('failure_message') or obj.get('failure_code') or 'motif inconnu'}."
        )
    return outcome


def _handle_dispute(
    conn: psycopg.Connection, kind: str, dispute: Mapping[str, Any], account: str | None
) -> list[str]:
    charge = dispute.get("charge")
    intent = dispute.get("payment_intent")
    payment = conn.execute(
        "SELECT p.id, p.booking_id, c.display_name FROM payments p "
        "JOIN bookings b ON b.id = p.booking_id JOIN coaches c ON c.id = b.coach_id "
        "WHERE p.charge_id = %s OR p.payment_intent_id = %s",
        (charge, intent),
    ).fetchone()
    due = (dispute.get("evidence_details") or {}).get("due_by")
    conn.execute(
        """
        INSERT INTO disputes (payment_id, stripe_account_id, stripe_dispute_id, charge_id,
                              amount_cents, reason, status, evidence_due_by)
        VALUES (%(payment)s, %(account)s, %(id)s, %(charge)s, %(amount)s, %(reason)s, %(status)s,
                %(due)s)
        ON CONFLICT (stripe_dispute_id) DO UPDATE SET
            status = EXCLUDED.status, reason = EXCLUDED.reason, amount_cents = EXCLUDED.amount_cents,
            evidence_due_by = EXCLUDED.evidence_due_by,
            payment_id = COALESCE(disputes.payment_id, EXCLUDED.payment_id), updated_at = now()
        """,
        {
            "payment": payment["id"] if payment else None,
            "account": account,
            "id": dispute.get("id"),
            "charge": charge,
            "amount": int(dispute.get("amount") or 0),
            "reason": str(dispute.get("reason") or "")[:60] or None,
            "status": str(dispute.get("status") or "unknown")[:40],
            "due": datetime.fromtimestamp(int(due), UTC) if due else None,
        },
    )
    if payment:
        if kind == "charge.dispute.closed":
            conn.execute(
                "UPDATE payments SET status = 'succeeded', updated_at = now() WHERE id = %s",
                (payment["id"],),
            )
            _refresh_payment_status(conn, payment["id"])
            if dispute.get("status") == "lost":
                conn.execute(
                    "UPDATE payments SET status = 'disputed', updated_at = now() WHERE id = %s",
                    (payment["id"],),
                )
        else:
            conn.execute(
                "UPDATE payments SET status = 'disputed', updated_at = now() WHERE id = %s",
                (payment["id"],),
            )
    conn.commit()
    who = payment["display_name"] if payment else (account or "compte inconnu")
    amount = int(dispute.get("amount") or 0) / 100
    link = stripe.dashboard_url(account)
    if kind == "charge.dispute.created":
        return [
            f"Litige ouvert ({amount:.2f} €, {dispute.get('reason') or 'motif inconnu'}) sur une séance de {who}. {link}"
        ]
    if kind == "charge.dispute.closed":
        return [f"Litige clos ({dispute.get('status')}) sur une séance de {who}. {link}"]
    return []
