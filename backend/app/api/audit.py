"""
Journal d'audit de l'administration (`GET /api/admin/audit`), réservé aux administrateurs.
Lecture seule : rien ici ne modifie ni ne supprime une ligne (cf. app/services/audit.py).
"""

from datetime import datetime
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Query
from pydantic import BaseModel

from app.api.deps import AdminUser, Conn
from app.core.config import settings
from app.services import audit

router = APIRouter(prefix="/api/admin", tags=["administration"])

PAGE_SIZE = 50


class AuditEntry(BaseModel):
    id: UUID
    created_at: datetime
    actor_label: str
    actor_role: str
    action: str
    entity_type: str
    entity_id: str | None
    entity_label: str | None
    # {"champ": {"avant": …, "apres": …}}
    changes: dict[str, Any]


class AuditActor(BaseModel):
    actor_label: str
    count: int


class AuditPage(BaseModel):
    items: list[AuditEntry]
    total: int
    page_size: int
    retention_days: int


@router.get("/audit/actors")
def list_audit_actors(conn: Conn, _: AdminUser) -> list[AuditActor]:
    """Les personnes qui ont agi (pour le filtre « Qui »), par ordre alphabétique."""
    return [
        AuditActor(actor_label=row["actor_label"], count=row["n"])
        for row in audit.list_actors(conn)
    ]


@router.get("/audit")
def list_audit(
    conn: Conn,
    _: AdminUser,
    q: str | None = Query(default=None, max_length=100),
    # Un ou plusieurs types séparés par des virgules (« post,event » : le contenu du site).
    entity_type: str | None = Query(default=None, max_length=120),
    action: str | None = Query(default=None, max_length=30),
    actor: str | None = Query(default=None, max_length=64),
    since: datetime | None = None,
    until: datetime | None = None,
    page: int = Query(default=1, ge=1, le=10_000),
) -> AuditPage:
    """Actions journalisées, la plus récente d'abord ; `q` cherche aussi dans le texte modifié."""
    rows, total = audit.list_logs(
        conn,
        query=(q or "").strip() or None,
        entity_types=[item.strip() for item in (entity_type or "").split(",") if item.strip()],
        action=action or None,
        actor=actor or None,
        since=since,
        until=until,
        limit=PAGE_SIZE,
        offset=(page - 1) * PAGE_SIZE,
    )
    return AuditPage(
        items=[AuditEntry(**row) for row in rows],
        total=total,
        page_size=PAGE_SIZE,
        retention_days=settings.audit_retention_days,
    )
