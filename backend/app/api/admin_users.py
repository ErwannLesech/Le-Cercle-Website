"""
Page Permissions de l'administration : qui a quel rôle (`/api/admin/roles`, `/people`).
Réservée aux administrateurs.

Une PERSONNE = un Discord (`discord_id`) : son compte du site (connexion) et sa fiche
joueur sont deux facettes reliées par cet identifiant, et les rôles vivent sur la fiche
(`players.admin_roles`). Nommer quelqu'un qui n'a pas de fiche en crée une (sans équipe,
invisible du site public), comme le font le bot Discord et la page Compte. Le statut
d'administrateur, lui, ne se change pas d'ici : `ADMIN_DISCORD_IDS` ou `users.is_admin`.
"""

from typing import Any

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, field_validator

from app.api.deps import AdminUser, Conn
from app.core.permissions import ROLE_KEYS, ROLES
from app.services import teams, users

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


class PersonOut(BaseModel):
    discord_id: str
    name: str
    team_name: str | None
    is_admin: bool
    has_account: bool
    roles: list[str]


class PermissionsOut(BaseModel):
    roles: list[RoleOut]
    # Les personnes qui ont déjà des droits (administrateurs et titulaires d'un rôle).
    people: list[PersonOut]


def _person_out(row: dict[str, Any]) -> PersonOut:
    return PersonOut(
        discord_id=row["discord_id"],
        name=row["handle"] or row["display_name"],
        team_name=row["team_name"],
        is_admin=row["is_admin"],
        has_account=row["has_account"],
        roles=list(row["admin_roles"]),
    )


@router.get("/roles")
def list_roles(conn: Conn, _: AdminUser) -> PermissionsOut:
    return PermissionsOut(
        roles=[
            RoleOut(key=key, label=label, description=description, permissions=sorted(perms))
            for key, (label, description, perms) in ROLES.items()
        ],
        people=[_person_out(row) for row in users.list_people(conn, listed_only=True)],
    )


@router.get("/people")
def search_people(
    conn: Conn, _: AdminUser, q: str = Query(min_length=2, max_length=60)
) -> list[PersonOut]:
    """Recherche d'une personne à nommer, par pseudo de fiche ou de compte."""
    return [_person_out(row) for row in users.list_people(conn, query=q.strip())]


@router.put("/people/{discord_id}/roles")
def set_roles(discord_id: str, data: RolesIn, conn: Conn, _: AdminUser) -> PersonOut:
    person = users.get_person(conn, discord_id)
    if person is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Personne introuvable")
    if person["player_id"] is None:
        if not data.roles:  # rien à retirer à quelqu'un qui n'a pas de fiche
            return _person_out(person)
        teams.get_or_create_player_by_discord(
            conn, discord_id, default_handle=person["display_name"]
        )
    users.set_roles(conn, discord_id, data.roles)
    updated = users.get_person(conn, discord_id)
    assert updated is not None
    return _person_out(updated)
