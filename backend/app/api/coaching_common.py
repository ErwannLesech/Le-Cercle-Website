"""
Éléments partagés des routes du coaching : réponses (fabriquées champ par champ, jamais
`SELECT *` renvoyé tel quel), adresse publique du site, erreurs métier et notifications.
"""

from collections.abc import Mapping, Sequence
from typing import Any

import psycopg
from fastapi import BackgroundTasks, Request
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse

from app.core.config import settings
from app.models.coaching import mask_siret
from app.services import coaching_notify
from app.services.coaching import CoachingError
from app.services.coaching_bookings import Notice
from app.services.coaching_rules import PAID_STATUSES


def base_url(request: Request) -> str:
    """`SITE_URL` si renseignée ; sinon l'hôte de la requête (Caddy le transmet tel quel)."""
    if settings.public_site_url:
        return settings.public_site_url
    host = request.headers.get("host", "localhost")
    local = host.startswith(("localhost", "127.0.0.1"))
    return f"{'http' if local else 'https'}://{host}"


async def coaching_error_handler(_: Request, error: Exception) -> JSONResponse:
    """Refus métier : `{detail, code, details}` (le front lit `detail` comme les autres erreurs)."""
    assert isinstance(error, CoachingError)
    return JSONResponse(
        jsonable_encoder({"detail": error.message, "code": error.code, "details": error.details}),
        status_code=error.status,
    )


def notify(
    background: BackgroundTasks, conn: psycopg.Connection, notices: Sequence[Notice]
) -> None:
    """Prépare (base) maintenant, envoie après la réponse ; jamais bloquant."""
    if not notices:
        return
    background.add_task(coaching_notify.dispatch, coaching_notify.prepare(conn, notices))


def alert(background: BackgroundTasks, texts: Sequence[str]) -> None:
    for text in texts:
        background.add_task(coaching_notify.send_plain_alert, text)


# --- Réponses ------------------------------------------------------------------------------


def offer_out(offer: Mapping[str, Any]) -> dict[str, Any]:
    return {
        "id": offer["id"],
        "title": offer["title"],
        "description": offer["description"],
        "duration_minutes": offer["duration_minutes"],
        "price_cents": offer["price_cents"],
        "session_type": offer["session_type"],
        "max_participants": offer["max_participants"],
        "active": offer["active"],
        "position": offer["position"],
    }


def reference_out(ref: Mapping[str, Any]) -> dict[str, Any]:
    return {
        "id": ref["id"],
        "team_or_org": ref["team_or_org"],
        "role": ref["role"],
        "period": ref["period"],
        "result": ref["result"],
        "url": ref["url"],
        "verified": ref["verified_at"] is not None,
    }


def step_out(step: Mapping[str, Any]) -> dict[str, Any]:
    return {"id": step["id"], "title": step["title"], "body": step["body"]}


def public_coach(
    coach: Mapping[str, Any],
    *,
    offers: Sequence[Mapping[str, Any]] = (),
    references: Sequence[Mapping[str, Any]] = (),
    steps: Sequence[Mapping[str, Any]] = (),
    bookable: bool = False,
    next_slot: Any = None,
    min_price_cents: int | None = None,
    verified_references: bool | None = None,
) -> dict[str, Any]:
    """Profil public : AUCUN champ privé (Discord, visio, SIRET, Stripe, compte du site)."""
    return {
        "slug": coach["slug"],
        "status": coach["status"],
        "display_name": coach["display_name"],
        "tagline": coach["tagline"],
        "bio": coach["bio"],
        "roles": list(coach["roles"] or []),
        "languages": list(coach["languages"] or []),
        "specialties": list(coach["specialties"] or []),
        "audience": list(coach["audience"] or []),
        "players_coached": list(coach["players_coached"] or []),
        "prerequisites": coach["prerequisites"],
        "links": list(coach["links"] or []),
        "location": coach["location"],
        "timezone": coach["timezone"],
        "photo_url": coach["photo_url"] or coach.get("account_avatar"),
        "banner_url": coach["banner_url"],
        "member_badge": coach["member_badge"],
        "verified_references": (
            verified_references if verified_references is not None else bool(references)
        ),
        "offers": [offer_out(o) for o in offers if o["active"]],
        "references": [reference_out(r) for r in references],
        "method_steps": [step_out(s) for s in steps],
        "bookable": bookable,
        "next_slot": next_slot,
        "min_price_cents": min_price_cents,
    }


def private_coach(coach: Mapping[str, Any], *, missing: Sequence[str]) -> dict[str, Any]:
    """Profil complet, pour le coach lui-même et l'administration."""
    return {
        "id": coach["id"],
        "user_id": coach["user_id"],
        "slug": coach["slug"],
        "status": coach["status"],
        "display_name": coach["display_name"],
        "tagline": coach["tagline"],
        "bio": coach["bio"],
        "roles": list(coach["roles"] or []),
        "languages": list(coach["languages"] or []),
        "specialties": list(coach["specialties"] or []),
        "audience": list(coach["audience"] or []),
        "players_coached": list(coach["players_coached"] or []),
        "prerequisites": coach["prerequisites"],
        "links": list(coach["links"] or []),
        "location": coach["location"],
        "timezone": coach["timezone"],
        "buffer_minutes": coach["buffer_minutes"],
        "photo_url": coach["photo_url"],
        # Photo Discord du compte : affichée tant que `photo_url` est vide.
        "account_avatar": coach.get("account_avatar"),
        "banner_url": coach["banner_url"],
        "siret": coach["siret"],
        "discord_private": coach["discord_private"],
        "visio_url": coach["visio_url"],
        "member_badge": coach["member_badge"],
        "stripe": {
            "connected": bool(coach["stripe_account_id"]),
            "charges_enabled": coach["charges_enabled"],
            "payouts_enabled": coach["payouts_enabled"],
            "details_submitted": coach["details_submitted"],
            "requirements_due": list(coach["requirements_due"] or []),
        },
        "missing": list(missing),
        "created_at": coach["created_at"],
        "updated_at": coach["updated_at"],
    }


def admin_coach_row(row: Mapping[str, Any]) -> dict[str, Any]:
    return {
        "id": row["id"],
        "slug": row["slug"],
        "status": row["status"],
        "display_name": row["display_name"],
        "photo_url": row["photo_url"] or row["user_avatar"],
        "user_name": row["user_name"],
        "user_avatar": row["user_avatar"],
        "member_badge": row["member_badge"],
        "siret_masked": mask_siret(row["siret"]),
        "stripe_account_id": row["stripe_account_id"],
        "charges_enabled": row["charges_enabled"],
        "payouts_enabled": row["payouts_enabled"],
        "upcoming_count": row["upcoming_count"],
        "coach_cancellations": row["coach_cancellations"],
        "active_offers": row["active_offers"],
        "unverified_references": row["unverified_references"],
    }


def _base_booking(row: Mapping[str, Any]) -> dict[str, Any]:
    return {
        "id": row["id"],
        "status": row["status"],
        "starts_at": row["starts_at"],
        "ends_at": row["ends_at"],
        "price_cents": row["price_cents"],
        "offer_title": row["offer_title"],
        "duration_minutes": row["duration_minutes"],
        "session_type": row["session_type"],
        "participants": list(row["participants"] or []),
        "refundable_until": row["refundable_until"],
        "hold_expires_at": row["hold_expires_at"],
        "cancelled_by": row["cancelled_by"],
        "cancel_reason": row["cancel_reason"],
        "cancelled_at": row["cancelled_at"],
        "confirmed_at": row["confirmed_at"],
        "coach_report": row["coach_report"],
        "no_show_reported_at": row["no_show_reported_at"],
        "amount_refunded_cents": row["amount_refunded_cents"] or 0,
        "payer_kind": row["payer_kind"],
        "created_at": row["created_at"],
    }


def booking_for_student(row: Mapping[str, Any]) -> dict[str, Any]:
    """Vue de l'élève : coordonnées du coach SEULEMENT une fois la séance payée."""
    paid = row["status"] in PAID_STATUSES
    return {
        **_base_booking(row),
        "coach": {
            "slug": row["coach_slug"],
            "display_name": row["coach_name"],
            "photo_url": row["coach_photo"],
            "timezone": row["coach_timezone"],
        },
        "coach_contact": (
            {"discord": row["discord_private"], "visio_url": row["visio_url"]} if paid else None
        ),
        "student_note": row["student_note"],
    }


def booking_for_coach(row: Mapping[str, Any]) -> dict[str, Any]:
    """Vue du coach : pseudo et avatar de l'élève, sa note ; jamais sa date de naissance."""
    return {
        **_base_booking(row),
        "student": {"display_name": row["student_name"], "avatar_url": row["student_avatar"]},
        "student_note": row["student_note"],
        "minor": row["payer_kind"] == "parent",
        "commission_cents": row["commission_cents"],
        "coach_net_cents": row["coach_net_cents"],
        "paid": row["payment_id"] is not None,
    }


def booking_for_admin(row: Mapping[str, Any]) -> dict[str, Any]:
    return {
        **booking_for_coach(row),
        "coach": {
            "id": row["coach_id"],
            "slug": row["coach_slug"],
            "display_name": row["coach_name"],
        },
        "commission_bps": row["commission_bps"],
        "payment_id": row["payment_id"],
        "payment_status": row["payment_status"],
        "payment_intent_id": row["payment_intent_id"],
        "stripe_account_id": row["stripe_account_id"],
        "accepted_terms_version": row["accepted_terms_version"],
        "accepted_at": row["accepted_at"],
    }
