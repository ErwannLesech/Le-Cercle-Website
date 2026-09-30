"""
Événements : lecture publique (`/api/events`) et gestion réservée aux administrateurs
(`/api/admin/events`).
"""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Response, status

from app.api.deps import Conn, EventsUser
from app.models.event import (
    BracketRequest,
    EventAdmin,
    EventAdminSummary,
    EventDetail,
    EventIn,
    EventPage,
    EventSummary,
    EventType,
    Match,
    PropagateRequest,
)
from app.services import brackets, events
from app.services.events import PhaseFilter
from app.services.posts import SlugTaken

public_router = APIRouter(prefix="/api/events", tags=["événements"])
admin_router = APIRouter(prefix="/api/admin/events", tags=["administration"])


def _not_found() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "Événement introuvable")


def _slug_conflict() -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, "Cette adresse (slug) est déjà utilisée")


def _admin(conn: Conn, row: dict) -> EventAdmin:  # type: ignore[type-arg]
    return EventAdmin.from_row(row, *events.load_content(conn, row["id"]))


@public_router.get("")
def list_events(
    conn: Conn,
    phase: Annotated[PhaseFilter | None, Query()] = None,
    type: Annotated[EventType | None, Query()] = None,
    include_cancelled: Annotated[bool, Query()] = True,
    limit: Annotated[int, Query(ge=1, le=200)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> EventPage:
    rows, total = events.list_public(conn, phase, type, include_cancelled, limit, offset)
    return EventPage(items=[EventSummary.from_row(row) for row in rows], total=total)


@public_router.get("/{slug}")
def read_event(slug: str, conn: Conn) -> EventDetail:
    row = events.get_public(conn, slug)
    if row is None:
        raise _not_found()
    return EventDetail.from_row(row, *events.load_content(conn, row["id"]))


@admin_router.get("")
def admin_list(conn: Conn, _: EventsUser) -> list[EventAdminSummary]:
    return [EventAdminSummary.from_row(row) for row in events.list_admin(conn)]


@admin_router.post("", status_code=status.HTTP_201_CREATED)
def admin_create(data: EventIn, conn: Conn, _: EventsUser) -> EventAdmin:
    try:
        return _admin(conn, events.create(conn, data))
    except SlugTaken:
        raise _slug_conflict() from None


@admin_router.post("/bracket")
def admin_generate_bracket(request: BracketRequest, _: EventsUser) -> list[Match]:
    """Squelette d'une phase (matchs vides, têtes de série placées) à partir des participants."""
    try:
        return brackets.generate(request.format, request.participants, request.groups, request.legs)
    except brackets.BracketError as error:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(error)) from None


@admin_router.post("/bracket/propagate")
def admin_propagate_bracket(request: PropagateRequest, _: EventsUser) -> list[Match]:
    """Recalcule un tableau saisi (vainqueurs, qualifiés) sans l'enregistrer : l'éditeur l'appelle
    dès qu'un match est renseigné, pour ne pas avoir à enregistrer l'événement à chaque score."""
    return brackets.propagate(request.format, request.matches)


@admin_router.get("/{event_id}")
def admin_read(event_id: UUID, conn: Conn, _: EventsUser) -> EventAdmin:
    row = events.get_admin(conn, event_id)
    if row is None:
        raise _not_found()
    return _admin(conn, row)


@admin_router.put("/{event_id}")
def admin_update(event_id: UUID, data: EventIn, conn: Conn, _: EventsUser) -> EventAdmin:
    try:
        row = events.update(conn, event_id, data)
    except SlugTaken:
        raise _slug_conflict() from None
    if row is None:
        raise _not_found()
    return _admin(conn, row)


@admin_router.delete("/{event_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete(event_id: UUID, conn: Conn, _: EventsUser) -> Response:
    if not events.delete(conn, event_id):
        raise _not_found()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
