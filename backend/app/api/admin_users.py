"""
Page Permissions de l'administration : qui a quel rôle (`/api/admin/users`).
Réservée aux administrateurs. Le statut d'administrateur lui-même ne se change pas
d'ici : il vient de `ADMIN_DISCORD_IDS` ou de la base (cf. services/users.py).
"""

from uuid import UUID

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, field_validator

from app.api.deps import AdminUser, Conn
from app.core.permissions import ROLE_KEYS, ROLES
from app.models.user import UserOut
from app.services import users

router = APIRouter(prefix="/api/admin", tags=["administration"])


class RoleOut(BaseModel):
    key: str
    label: str
    description: str
    permissions: list[str]


class RolesIn(BaseModel):
    roles: list[str]

    @field_validator("roles")
    @classmethod
    def _known_roles(cls, value: list[str]) -> list[str]:
        unknown = [role for role in value if role not in ROLE_KEYS]
        if unknown:
            raise ValueError(f"rôle inconnu : {', '.join(unknown)}")
        return [role for role in ROLE_KEYS if role in value]  # sans doublon, ordre stable


class AdminUserOut(UserOut):
    discord_id: str


class LinkedPlayerOut(BaseModel):
    """Fiche joueur liée à un Discord : peut recevoir des rôles avant même d'avoir un compte."""

    id: UUID
    handle: str
    discord_id: str
    team_name: str | None
    admin_roles: list[str]
    has_account: bool


class PermissionsOut(BaseModel):
    roles: list[RoleOut]
    users: list[AdminUserOut]
    players: list[LinkedPlayerOut]


def _user_out(row: dict) -> AdminUserOut:
    return AdminUserOut(**UserOut.from_row(row).model_dump(), discord_id=row["discord_id"])


@router.get("/roles")
def list_roles(conn: Conn, _: AdminUser) -> PermissionsOut:
    return PermissionsOut(
        roles=[
            RoleOut(key=key, label=label, description=description, permissions=sorted(perms))
            for key, (label, description, perms) in ROLES.items()
        ],
        users=[_user_out(row) for row in users.list_all(conn)],
        players=[LinkedPlayerOut(**row) for row in users.list_linked_players(conn)],
    )


@router.put("/users/{user_id}/roles")
def set_roles(user_id: UUID, data: RolesIn, conn: Conn, _: AdminUser) -> AdminUserOut:
    row = users.set_admin_roles(conn, str(user_id), data.roles)
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Compte introuvable")
    return _user_out(row)


@router.put("/players/{player_id}/roles")
def set_player_roles(player_id: UUID, data: RolesIn, conn: Conn, _: AdminUser) -> LinkedPlayerOut:
    """Rôles donnés via la fiche joueur (liée à un Discord), effectifs à la connexion."""
    row = users.set_player_roles(conn, str(player_id), data.roles)
    if row is None:
        raise HTTPException(
            status.HTTP_404_NOT_FOUND, "Fiche joueur introuvable ou sans Discord lié"
        )
    return LinkedPlayerOut(**row)
