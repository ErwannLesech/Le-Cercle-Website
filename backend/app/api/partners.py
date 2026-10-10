"""
Partenaires : lecture publique (`/api/partners`) et gestion réservée aux
administrateurs (`/api/admin/partners`).
"""

from uuid import UUID

from fastapi import APIRouter, HTTPException, Response, status

from app.api.deps import AdminUser, Conn
from app.models.partner import PartnerAdmin, PartnerIn, PartnerOut
from app.services import audit, partners

public_router = APIRouter(prefix="/api/partners", tags=["partenaires"])
admin_router = APIRouter(prefix="/api/admin/partners", tags=["administration"])

# Champs suivis par le journal d'audit (cf. app/services/audit.py).
PARTNER_AUDIT_FIELDS = (
    "name", "tier", "category", "category_en", "description", "description_en", "logo_url",
    "url", "since_year", "sort_order", "is_visible",
)  # fmt: skip


def _not_found() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "Partenaire introuvable")


@public_router.get("")
def list_partners(conn: Conn) -> list[PartnerOut]:
    return [PartnerOut.from_row(row) for row in partners.list_visible(conn)]


@admin_router.get("")
def admin_list(conn: Conn, _: AdminUser) -> list[PartnerAdmin]:
    return [PartnerAdmin.from_row(row) for row in partners.list_admin(conn)]


@admin_router.post("", status_code=status.HTTP_201_CREATED)
def admin_create(data: PartnerIn, conn: Conn, admin: AdminUser) -> PartnerAdmin:
    created = partners.create(conn, data)
    audit.record(
        conn,
        admin,
        "create",
        "partner",
        entity_id=created["id"],
        entity_label=created["name"],
        changes=audit.diff(None, created, PARTNER_AUDIT_FIELDS),
    )
    return PartnerAdmin.from_row(created)


@admin_router.get("/{partner_id}")
def admin_read(partner_id: UUID, conn: Conn, _: AdminUser) -> PartnerAdmin:
    row = partners.get_admin(conn, partner_id)
    if row is None:
        raise _not_found()
    return PartnerAdmin.from_row(row)


@admin_router.put("/{partner_id}")
def admin_update(partner_id: UUID, data: PartnerIn, conn: Conn, admin: AdminUser) -> PartnerAdmin:
    before = partners.get_admin(conn, partner_id)
    row = partners.update(conn, partner_id, data)
    if row is None:
        raise _not_found()
    audit.record(
        conn,
        admin,
        "update",
        "partner",
        entity_id=partner_id,
        entity_label=row["name"],
        changes=audit.diff(before, row, PARTNER_AUDIT_FIELDS),
    )
    return PartnerAdmin.from_row(row)


@admin_router.delete("/{partner_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete(partner_id: UUID, conn: Conn, admin: AdminUser) -> Response:
    before = partners.get_admin(conn, partner_id)
    if not partners.delete(conn, partner_id):
        raise _not_found()
    audit.record(
        conn,
        admin,
        "delete",
        "partner",
        entity_id=partner_id,
        entity_label=before["name"] if before else None,
        changes=audit.diff(before, None, PARTNER_AUDIT_FIELDS),
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
