"""
Coaching (Lot 2, docs/coaching.md) :
- `/api/coaching` : liste et profils publics, créneaux libres, réservation et suivi de l'élève,
  accord du représentant légal ;
- `/api/coaching/coach` : espace du coach (profil, offres, disponibilités, séances) ;
- `/api/admin/coaching` : validation des coachs, réglages (taux de commission), séances.

Tout répond 404 tant que `COACHING_ENABLED` est faux : le module reste fermé en production.
"""

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel

from app.api.deps import CoachingAdmin, CoachUser, Conn, MemberUser
from app.core.config import settings
from app.models.coaching import (
    AvailabilityOut,
    AvailabilityRuleIn,
    BookingCreatedOut,
    BookingIn,
    BookingOut,
    CancelIn,
    CoachAdminIn,
    CoachAdminOut,
    CoachCardOut,
    CoachCreateIn,
    CoachingSettingsIn,
    CoachProfileIn,
    CoachProfileOut,
    CoachSelfOut,
    ExceptionIn,
    ExceptionOut,
    GuardianAuthorizationInfo,
    OfferIn,
    OfferOut,
    ReferenceOut,
    RuleOut,
    SessionNoteIn,
    SlotsOut,
)
from app.services import audit, coaching, coaching_bookings
from app.services import coaching_slots as slots

MAX_SLOT_RANGE = timedelta(days=35)
DEFAULT_SLOT_RANGE = timedelta(days=14)

COACH_AUDIT_FIELDS = ("status", "employment_type", "is_cercle_member", "player_id", "slug")
SETTINGS_AUDIT_FIELDS = tuple(coaching.DEFAULT_SETTINGS)


def _enabled() -> None:
    if not settings.coaching_enabled:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not Found")


router = APIRouter(prefix="/api/coaching", tags=["coaching"], dependencies=[Depends(_enabled)])
coach_router = APIRouter(
    prefix="/api/coaching/coach", tags=["coaching"], dependencies=[Depends(_enabled)]
)
admin_router = APIRouter(
    prefix="/api/admin/coaching", tags=["administration"], dependencies=[Depends(_enabled)]
)


def _booking_error(error: coaching_bookings.BookingError) -> HTTPException:
    return HTTPException(error.status, {"code": error.code, "message": error.message})


def _not_found(what: str = "Coach") -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, f"{what} introuvable")


# --- Public --------------------------------------------------------------------------


def _verified_count(references: list[dict[str, Any]]) -> int:
    return sum(1 for reference in references if reference["verified_at"])


@router.get("/coaches")
def list_coaches(
    conn: Conn,
    role: str | None = Query(default=None, max_length=10),
    language: str | None = Query(default=None, max_length=2),
) -> list[CoachCardOut]:
    now = datetime.now(UTC)
    cards = []
    for row in coaching.list_public(conn, role=role, language=language):
        offers = coaching.list_offers(conn, row["id"], active_only=True)
        if not offers:
            continue  # un coach sans offre n'a rien à réserver : pas dans la liste
        references = coaching.list_references(conn, row["id"])
        cards.append(
            CoachCardOut.from_row(
                row,
                offers,
                coaching.next_slots(conn, row, offers, now=now),
                _verified_count(references),
            )
        )
    return cards


@router.get("/coaches/{slug}")
def read_coach(slug: str, conn: Conn) -> CoachProfileOut:
    row = coaching.get_by_slug(conn, slug)
    if row is None or row["status"] != "active":
        raise _not_found()
    offers = coaching.list_offers(conn, row["id"], active_only=True)
    return CoachProfileOut.build(
        row,
        offers,
        coaching.list_references(conn, row["id"]),
        coaching.next_slots(conn, row, offers),
    )


@router.get("/coaches/{slug}/slots")
def read_slots(
    slug: str,
    offer_id: str,
    conn: Conn,
    start: datetime | None = None,
    end: datetime | None = None,
) -> SlotsOut:
    row = coaching.get_by_slug(conn, slug)
    if row is None or row["status"] != "active":
        raise _not_found()
    try:
        offer = coaching.get_offer(conn, row["id"], UUID(offer_id))
    except ValueError:
        offer = None
    if offer is None or not offer["is_active"]:
        raise _not_found("Offre")
    now = datetime.now(UTC)
    start = start or now
    end = end or start + DEFAULT_SLOT_RANGE
    if start.tzinfo is None or end.tzinfo is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Dates avec fuseau attendues")
    if end - start > MAX_SLOT_RANGE:
        end = start + MAX_SLOT_RANGE
    return SlotsOut(
        timezone=row["timezone"],
        starts=coaching.coach_slots(conn, row, offer, start, end, now=now),
        duration_minutes=offer["duration_minutes"],
    )


# --- Élève ---------------------------------------------------------------------------


class StudentStatus(BaseModel):
    """Ce que le formulaire de réservation doit demander à cette personne."""

    birth_date_known: bool
    is_minor: bool
    guardian_authorized: bool
    is_coach: bool


@router.get("/student")
def student_status(user: MemberUser, conn: Conn) -> StudentStatus:
    now = datetime.now(UTC)
    row = conn.execute("SELECT birth_date FROM users WHERE id = %s", (user["id"],)).fetchone()
    birth = row["birth_date"] if row else None
    minor = birth is not None and slots.is_minor(birth, now.date())
    return StudentStatus(
        birth_date_known=birth is not None,
        is_minor=minor,
        guardian_authorized=minor
        and coaching_bookings.valid_authorization(conn, user["id"], now) is not None,
        is_coach=coaching.get_by_user(conn, user["id"]) is not None,
    )


@router.post("/coaches/{slug}/bookings", status_code=status.HTTP_201_CREATED)
def create_booking(slug: str, data: BookingIn, user: MemberUser, conn: Conn) -> BookingCreatedOut:
    coach = coaching.get_by_slug(conn, slug)
    if coach is None:
        raise _not_found()
    try:
        result = coaching_bookings.create_booking(conn, user, coach, data)
    except coaching_bookings.BookingError as error:
        raise _booking_error(error) from None
    return BookingCreatedOut(
        bookings=[BookingOut.from_row(row) for row in result["bookings"]],
        guardian_email_sent=result["guardian_email_sent"],
    )


@router.get("/bookings")
def my_bookings(user: MemberUser, conn: Conn) -> list[BookingOut]:
    return [
        BookingOut.from_row(row) for row in coaching_bookings.list_for_student(conn, user["id"])
    ]


@router.post("/bookings/{booking_id}/cancel")
def cancel_my_booking(
    booking_id: UUID, user: MemberUser, conn: Conn, data: CancelIn | None = None
) -> BookingOut:
    booking = coaching_bookings.get_for_student(conn, user["id"], booking_id)
    if booking is None:
        raise _not_found("Séance")
    try:
        updated = coaching_bookings.cancel(conn, booking, "student", data.reason if data else None)
    except coaching_bookings.BookingError as error:
        raise _booking_error(error) from None
    return BookingOut.from_row(updated)


@router.get("/guardian/{token}")
def guardian_info(token: str, conn: Conn) -> GuardianAuthorizationInfo:
    try:
        info = coaching_bookings.guardian_info(conn, token)
    except coaching_bookings.BookingError as error:
        raise _booking_error(error) from None
    if info is None:
        raise _not_found("Lien")
    return GuardianAuthorizationInfo(**info)


@router.post("/guardian/{token}")
def guardian_authorize(token: str, conn: Conn) -> GuardianAuthorizationInfo:
    """Accord du représentant légal : le lien de l'e-mail suffit (il est personnel et secret)."""
    try:
        info = coaching_bookings.guardian_authorize(conn, token)
    except coaching_bookings.BookingError as error:
        raise _booking_error(error) from None
    if info is None:
        raise _not_found("Lien")
    return GuardianAuthorizationInfo(**info)


# --- Espace du coach -----------------------------------------------------------------


def _self_view(conn: Conn, coach: dict[str, Any]) -> CoachSelfOut:
    return CoachSelfOut.build_self(
        coach,
        coaching.list_offers(conn, coach["id"], active_only=False),
        coaching.list_references(conn, coach["id"]),
        coaching.completeness_problems(conn, coach),
    )


@coach_router.get("/profile")
def coach_profile(coach: CoachUser, conn: Conn) -> CoachSelfOut:
    return _self_view(conn, coach)


@coach_router.put("/profile")
def update_coach_profile(data: CoachProfileIn, coach: CoachUser, conn: Conn) -> CoachSelfOut:
    updated = coaching.update_profile(conn, coach["id"], data)
    return _self_view(conn, updated)


@coach_router.post("/submit")
def submit_profile(coach: CoachUser, conn: Conn) -> CoachSelfOut:
    """Soumet le profil à la validation de l'administration (statut « en attente »)."""
    if coach["status"] not in ("draft", "pending"):
        raise HTTPException(status.HTTP_409_CONFLICT, "Ce profil est déjà validé ou suspendu.")
    try:
        updated = coaching.submit_for_review(conn, coach)
    except coaching.IncompleteProfile as error:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, {"code": "incomplete", "missing": error.problems}
        ) from None
    return _self_view(conn, updated)


def _price_error(error: coaching.PriceNotAllowed) -> HTTPException:
    return HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(error))


@coach_router.get("/offers")
def coach_offers(coach: CoachUser, conn: Conn) -> list[OfferOut]:
    return [
        OfferOut.from_row(o) for o in coaching.list_offers(conn, coach["id"], active_only=False)
    ]


@coach_router.post("/offers", status_code=status.HTTP_201_CREATED)
def create_offer(data: OfferIn, coach: CoachUser, conn: Conn) -> OfferOut:
    try:
        return OfferOut.from_row(coaching.create_offer(conn, coach["id"], data))
    except coaching.PriceNotAllowed as error:
        raise _price_error(error) from None


@coach_router.put("/offers/{offer_id}")
def update_offer(offer_id: UUID, data: OfferIn, coach: CoachUser, conn: Conn) -> OfferOut:
    try:
        row = coaching.update_offer(conn, coach["id"], offer_id, data)
    except coaching.PriceNotAllowed as error:
        raise _price_error(error) from None
    if row is None:
        raise _not_found("Offre")
    return OfferOut.from_row(row)


@coach_router.delete("/offers/{offer_id}")
def delete_offer(offer_id: UUID, coach: CoachUser, conn: Conn) -> dict[str, str]:
    result = coaching.delete_offer(conn, coach["id"], offer_id)
    if result is None:
        raise _not_found("Offre")
    return {"result": result}


def _availability(conn: Conn, coach: dict[str, Any]) -> AvailabilityOut:
    return AvailabilityOut(
        timezone=coach["timezone"],
        rules=[RuleOut(**r) for r in coaching.list_rules(conn, coach["id"])],
        exceptions=[ExceptionOut(**e) for e in coaching.list_exceptions(conn, coach["id"])],
    )


@coach_router.get("/availability")
def coach_availability(coach: CoachUser, conn: Conn) -> AvailabilityOut:
    return _availability(conn, coach)


@coach_router.put("/availability/rules")
def replace_rules(rules: list[AvailabilityRuleIn], coach: CoachUser, conn: Conn) -> AvailabilityOut:
    if len(rules) > 60:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Trop de plages horaires")
    coaching.replace_rules(conn, coach["id"], rules)
    return _availability(conn, coach)


@coach_router.post("/availability/exceptions", status_code=status.HTTP_201_CREATED)
def add_exception(data: ExceptionIn, coach: CoachUser, conn: Conn) -> ExceptionOut:
    return ExceptionOut(**coaching.add_exception(conn, coach["id"], data))


@coach_router.delete(
    "/availability/exceptions/{exception_id}", status_code=status.HTTP_204_NO_CONTENT
)
def delete_exception(exception_id: UUID, coach: CoachUser, conn: Conn) -> Response:
    if not coaching.delete_exception(conn, coach["id"], exception_id):
        raise _not_found("Exception")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _own_booking(conn: Conn, coach: dict[str, Any], booking_id: UUID) -> dict[str, Any]:
    booking = coaching_bookings.get_booking(conn, booking_id)
    if booking is None or booking["coach_id"] != coach["id"]:
        raise _not_found("Séance")
    return booking


@coach_router.get("/bookings")
def coach_bookings(coach: CoachUser, conn: Conn) -> list[BookingOut]:
    return [
        BookingOut.from_row(row, for_coach=True)
        for row in coaching_bookings.list_for_coach(conn, coach["id"])
    ]


def _coach_action(booking_id: UUID, coach: dict[str, Any], conn: Conn, action: Any) -> BookingOut:
    booking = _own_booking(conn, coach, booking_id)
    try:
        return BookingOut.from_row(action(booking), for_coach=True)
    except coaching_bookings.BookingError as error:
        raise _booking_error(error) from None


@coach_router.post("/bookings/{booking_id}/confirm")
def confirm_booking(booking_id: UUID, coach: CoachUser, conn: Conn) -> BookingOut:
    return _coach_action(
        booking_id, coach, conn, lambda b: coaching_bookings.coach_confirm(conn, b)
    )


@coach_router.post("/bookings/{booking_id}/decline")
def decline_booking(
    booking_id: UUID, coach: CoachUser, conn: Conn, data: CancelIn | None = None
) -> BookingOut:
    reason = data.reason if data else None
    return _coach_action(
        booking_id, coach, conn, lambda b: coaching_bookings.coach_decline(conn, b, reason)
    )


@coach_router.post("/bookings/{booking_id}/cancel")
def coach_cancel_booking(
    booking_id: UUID, coach: CoachUser, conn: Conn, data: CancelIn | None = None
) -> BookingOut:
    reason = data.reason if data else None
    return _coach_action(
        booking_id, coach, conn, lambda b: coaching_bookings.cancel(conn, b, "coach", reason)
    )


@coach_router.post("/bookings/{booking_id}/complete")
def complete_booking(booking_id: UUID, coach: CoachUser, conn: Conn) -> BookingOut:
    return _coach_action(
        booking_id, coach, conn, lambda b: coaching_bookings.coach_close(conn, b, "completed")
    )


@coach_router.post("/bookings/{booking_id}/no-show")
def no_show_booking(booking_id: UUID, coach: CoachUser, conn: Conn) -> BookingOut:
    return _coach_action(
        booking_id, coach, conn, lambda b: coaching_bookings.coach_close(conn, b, "no_show")
    )


@coach_router.put("/bookings/{booking_id}/note")
def save_note(
    booking_id: UUID, data: SessionNoteIn, coach: CoachUser, conn: Conn, user: MemberUser
) -> BookingOut:
    booking = _own_booking(conn, coach, booking_id)
    return BookingOut.from_row(
        coaching_bookings.save_note(conn, booking, user["id"], data), for_coach=True
    )


# --- Administration ------------------------------------------------------------------


@admin_router.get("/coaches")
def admin_list_coaches(conn: Conn, _: CoachingAdmin) -> list[CoachAdminOut]:
    return [CoachAdminOut.from_row(row) for row in coaching.list_admin(conn)]


@admin_router.get("/coaches/{coach_id}")
def admin_read_coach(coach_id: UUID, conn: Conn, _: CoachingAdmin) -> CoachSelfOut:
    row = coaching.get_by_id(conn, coach_id)
    if row is None:
        raise _not_found()
    return _self_view(conn, row)


@admin_router.post("/coaches", status_code=status.HTTP_201_CREATED)
def admin_create_coach(data: CoachCreateIn, conn: Conn, user: CoachingAdmin) -> CoachAdminOut:
    try:
        row = coaching.create_coach(conn, data)
    except coaching.UnknownUser:
        raise HTTPException(
            status.HTTP_404_NOT_FOUND,
            "Aucun compte du site n'a cet identifiant Discord : la personne doit d'abord se connecter.",
        ) from None
    except coaching.AlreadyCoach:
        raise HTTPException(status.HTTP_409_CONFLICT, "Cette personne est déjà coach.") from None
    except coaching.SlugTaken:
        raise HTTPException(status.HTTP_409_CONFLICT, "Cette adresse est déjà utilisée.") from None
    audit.record(
        conn,
        user,
        "create",
        "coach",
        entity_id=row["id"],
        entity_label=row["display_name"],
        changes=audit.diff(None, row, COACH_AUDIT_FIELDS),
    )
    return CoachAdminOut.from_row(row)


@admin_router.put("/coaches/{coach_id}")
def admin_update_coach(
    coach_id: UUID, data: CoachAdminIn, conn: Conn, user: CoachingAdmin
) -> CoachAdminOut:
    previous = coaching.get_by_id(conn, coach_id)
    if previous is None:
        raise _not_found()
    try:
        row = coaching.admin_update(conn, coach_id, data)
    except coaching.SlugTaken:
        raise HTTPException(status.HTTP_409_CONFLICT, "Cette adresse est déjà utilisée.") from None
    assert row is not None
    audit.record(
        conn,
        user,
        "update",
        "coach",
        entity_id=coach_id,
        entity_label=row["display_name"],
        changes=audit.diff(previous, row, COACH_AUDIT_FIELDS),
    )
    return CoachAdminOut.from_row(row)


class VerifyIn(BaseModel):
    verified: bool


@admin_router.put("/coaches/{coach_id}/references/{reference_id}/verify")
def admin_verify_reference(
    coach_id: UUID, reference_id: UUID, data: VerifyIn, conn: Conn, user: CoachingAdmin
) -> ReferenceOut:
    coach = coaching.get_by_id(conn, coach_id)
    row = coaching.verify_reference(conn, coach_id, reference_id, user["id"], data.verified)
    if coach is None or row is None:
        raise _not_found("Référence")
    audit.record(
        conn,
        user,
        "update",
        "coach",
        entity_id=coach_id,
        entity_label=coach["display_name"],
        changes={
            "reference_verifiee": {
                "avant": not data.verified,
                "apres": data.verified,
                "titre": row["title"],
            }
        },
    )
    return ReferenceOut.from_row(row)


@admin_router.get("/settings")
def admin_read_settings(conn: Conn, _: CoachingAdmin) -> dict[str, int]:
    return coaching.get_settings(conn)


@admin_router.put("/settings")
def admin_update_settings(
    data: CoachingSettingsIn, conn: Conn, user: CoachingAdmin
) -> dict[str, int]:
    previous = coaching.get_settings(conn)
    updated = coaching.update_settings(conn, data)
    audit.record(
        conn,
        user,
        "update",
        "coaching_settings",
        entity_label="Réglages du coaching",
        changes=audit.diff(previous, updated, SETTINGS_AUDIT_FIELDS),
    )
    return updated


@admin_router.get("/bookings")
def admin_list_bookings(conn: Conn, _: CoachingAdmin) -> list[BookingOut]:
    return [BookingOut.from_row(row, for_coach=True) for row in coaching_bookings.list_admin(conn)]


@admin_router.post("/bookings/{booking_id}/cancel")
def admin_cancel_booking(
    booking_id: UUID, conn: Conn, user: CoachingAdmin, data: CancelIn | None = None
) -> BookingOut:
    booking = coaching_bookings.get_booking(conn, booking_id)
    if booking is None:
        raise _not_found("Séance")
    reason = data.reason if data else None
    try:
        updated = coaching_bookings.cancel(conn, booking, "admin", reason)
    except coaching_bookings.BookingError as error:
        raise _booking_error(error) from None
    audit.record(
        conn,
        user,
        "update",
        "booking",
        entity_id=booking_id,
        entity_label=f"{booking['coach_name']} - {booking['offer_title']}",
        changes={"status": {"avant": booking["status"], "apres": "cancelled"}},
    )
    return BookingOut.from_row(updated, for_coach=True)
