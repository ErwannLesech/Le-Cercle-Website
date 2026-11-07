"""
Événements : lecture publique (`/api/events`) et gestion réservée aux administrateurs
(`/api/admin/events`).
"""

from typing import Annotated, Any
from uuid import UUID

import psycopg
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
    ParticipantIn,
    PropagateRequest,
    Result,
    StageOut,
)
from app.services import audit, brackets, events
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


# Champs suivis par le journal d'audit (cf. app/services/audit.py). Le contenu (phases, podium,
# visuels) y figure sous forme de lignes lisibles ; les matchs, trop nombreux pour être listés
# en entier, ne sont journalisés que pour ceux qui ont changé (`matchs`).
EVENT_AUDIT_FIELDS = (
    "title", "title_en", "type", "summary", "summary_en", "body", "body_en", "game", "location",
    "prize", "prize_en", "cover_url", "starts_at", "ends_at", "is_cancelled",
    "registration_status", "registration_url", "stream_url", "bracket_url", "slug",
    "rules", "rules_en", "rules_url", "rules_file_url", "is_featured", "is_published", "phases", "podium", "visuels",
    "participants",
)  # fmt: skip
MATCH_STATUS_LABEL = {"postponed": "reporté", "forfeit": "forfait"}
STAGE_FORMAT_LABEL = {
    "single_elimination": "élimination directe",
    "double_elimination": "double élimination",
    "round_robin": "poules",
    "league": "championnat",
    "free": "format libre",
}


def _match_lines(stages: list[StageOut]) -> list[str]:
    """Une ligne par match : « Phase · winners · tour 2, match 1 : Alpha 2-1 Bravo »."""
    lines = []
    for stage in stages:
        for match in stage.matches:
            if match.is_bye:
                continue
            where = [stage.name, *([match.group_name] if match.group_name else []), match.bracket]
            side_a, side_b = match.a_name or "?", match.b_name or "?"
            if match.a_score is None and match.b_score is None:
                versus = f"{side_a} vs {side_b}"
            else:
                versus = f"{side_a} {match.a_score}-{match.b_score} {side_b}"
            winner = f" (vainqueur : {match.winner.upper()})" if match.winner else ""
            # Planning : « le 2026-10-16 19:00 UTC, BO3, reporté ».
            planning = [
                *([f"le {match.starts_at:%Y-%m-%d %H:%M %Z}"] if match.starts_at else []),
                *([f"BO{match.best_of}"] if match.best_of else []),
                *([MATCH_STATUS_LABEL[match.status]] if match.status else []),
                *(
                    [f"points {match.win_points or 0}/{match.loss_points or 0}"]
                    if match.win_points is not None or match.loss_points is not None
                    else []
                ),
            ]
            lines.append(
                f"{' · '.join(where)} · tour {match.round_no}, match {match.match_no} : "
                f"{versus}{winner}" + (f" ({', '.join(planning)})" if planning else "")
            )
    return lines


def adjusted_points(stage: StageOut) -> str:
    """« Alpha 7, Bravo 4 » : les points ajustés à la main d'une phase, lisibles dans le journal."""
    return ", ".join(f"{row.name} {row.points}" for row in stage.manual_points)


def _podium_line(result: Result) -> str:
    places = f"{result.place}-{result.place_to}" if result.place_to else str(result.place)
    return f"{places}. {result.name}" + (f" ({result.detail})" if result.detail else "")


def _event_audit_view(
    row: dict[str, Any] | None,
    content: tuple[list[StageOut], list[Result], list[Any], list[Any], list[ParticipantIn]] | None,
) -> dict[str, Any] | None:
    """La fiche d'événement telle que le journal la compare : colonnes + contenu en lignes."""
    if row is None or content is None:
        return None
    stages, results, images, _, participants = content
    return {
        **row,
        "is_published": row["published_at"] is not None,
        "phases": [
            f"{stage.name} ({STAGE_FORMAT_LABEL.get(stage.format, stage.format)}) : "
            f"{len(stage.matches)} matchs"
            + (", classement saisi à la main" if stage.manual_standings else "")
            + (f", points ajustés : {adjusted_points(stage)}" if stage.manual_points else "")
            + (
                f", compte pour la phase {stage.counts_toward + 1}"
                if stage.counts_toward is not None
                else ""
            )
            for stage in stages
        ],
        "podium": [_podium_line(result) for result in results],
        "visuels": [image.url for image in images],
        "participants": [
            f"{participant.name} ({participant.logo_url or 'sans logo'})"
            for participant in participants
        ],
        "_matchs": _match_lines(stages),
    }


def _event_changes(
    before: dict[str, Any] | None, after: dict[str, Any] | None
) -> dict[str, dict[str, Any]]:
    changes = audit.diff(before, after, EVENT_AUDIT_FIELDS)
    if before is not None and after is not None:
        delta = audit.lines_delta(before["_matchs"], after["_matchs"])
        if delta:
            changes["matchs"] = delta
    return changes


def _event_view(conn: psycopg.Connection, row: dict[str, Any] | None) -> dict[str, Any] | None:
    if row is None:
        return None
    return _event_audit_view(row, events.load_content(conn, row["id"]))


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
    # Prochains matchs planifiés des compétitions en cours ou à venir (bandeau, accueil).
    coming = events.next_matches(
        conn, [row["id"] for row in rows if row["phase"] != "past" and not row["is_cancelled"]]
    )
    return EventPage(
        items=[EventSummary.from_row(row, coming.get(row["id"])) for row in rows], total=total
    )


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
def admin_create(data: EventIn, conn: Conn, user: EventsUser) -> EventAdmin:
    try:
        created = events.create(conn, data)
    except SlugTaken:
        raise _slug_conflict() from None
    content = events.load_content(conn, created["id"])
    audit.record(
        conn,
        user,
        "create",
        "event",
        entity_id=created["id"],
        entity_label=created["title"],
        changes=_event_changes(None, _event_audit_view(created, content)),
    )
    return EventAdmin.from_row(created, *content)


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
def admin_update(event_id: UUID, data: EventIn, conn: Conn, user: EventsUser) -> EventAdmin:
    before = _event_view(conn, events.get_admin(conn, event_id))
    try:
        row = events.update(conn, event_id, data)
    except SlugTaken:
        raise _slug_conflict() from None
    if row is None:
        raise _not_found()
    content = events.load_content(conn, event_id)
    audit.record(
        conn,
        user,
        "update",
        "event",
        entity_id=event_id,
        entity_label=row["title"],
        changes=_event_changes(before, _event_audit_view(row, content)),
    )
    return EventAdmin.from_row(row, *content)


@admin_router.delete("/{event_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete(event_id: UUID, conn: Conn, user: EventsUser) -> Response:
    before = _event_view(conn, events.get_admin(conn, event_id))
    if not events.delete(conn, event_id):
        raise _not_found()
    audit.record(
        conn,
        user,
        "delete",
        "event",
        entity_id=event_id,
        entity_label=before["title"] if before else None,
        changes=_event_changes(before, None),
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
