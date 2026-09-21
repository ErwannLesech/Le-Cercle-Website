"""
Partenaires : lecture publique (`/api/partners`) et gestion réservée aux
administrateurs (`/api/admin/partners`).
"""

from uuid import UUID

from fastapi import APIRouter, HTTPException, Response, status

from app.api.deps import AdminUser, Conn
from app.models.partner import PartnerAdmin, PartnerIn, PartnerOut
from app.services import partners

public_router = APIRouter(prefix="/api/partners", tags=["partenaires"])
admin_router = APIRouter(prefix="/api/admin/partners", tags=["administration"])


def _not_found() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "Partenaire introuvable")


@public_router.get("")
def list_partners(conn: Conn) -> list[PartnerOut]:
    return [PartnerOut.from_row(row) for row in partners.list_visible(conn)]


@admin_router.get("")
def admin_list(conn: Conn, _: AdminUser) -> list[PartnerAdmin]:
    return [PartnerAdmin.from_row(row) for row in partners.list_admin(conn)]


@admin_router.post("", status_code=status.HTTP_201_CREATED)
def admin_create(data: PartnerIn, conn: Conn, _: AdminUser) -> PartnerAdmin:
    return PartnerAdmin.from_row(partners.create(conn, data))


@admin_router.get("/{partner_id}")
def admin_read(partner_id: UUID, conn: Conn, _: AdminUser) -> PartnerAdmin:
    row = partners.get_admin(conn, partner_id)
    if row is None:
        raise _not_found()
    return PartnerAdmin.from_row(row)


@admin_router.put("/{partner_id}")
def admin_update(partner_id: UUID, data: PartnerIn, conn: Conn, _: AdminUser) -> PartnerAdmin:
    row = partners.update(conn, partner_id, data)
    if row is None:
        raise _not_found()
    return PartnerAdmin.from_row(row)


@admin_router.delete("/{partner_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete(partner_id: UUID, conn: Conn, _: AdminUser) -> Response:
    if not partners.delete(conn, partner_id):
        raise _not_found()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
