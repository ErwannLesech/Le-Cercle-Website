"""
Page Permissions de l'administration : qui a quel rôle (`/api/admin/roles`, `/people`).
Réservée aux administrateurs.

Une PERSONNE = un Discord (`discord_id`) : son compte du site (connexion) et sa fiche
joueur sont deux facettes reliées par cet identifiant, et les rôles vivent sur la fiche
(`players.admin_roles`). Nommer quelqu'un qui n'a pas de fiche en crée une (sans équipe,
invisible du site public), comme le font le bot Discord et la page Compte. Le statut
d'administrateur se donne ou se retire d'ici (même avant la première connexion), mais seulement par un administrateur « racine »
(son Discord figure dans `ADMIN_DISCORD_IDS`) ; ceux-là ne peuvent pas être retirés.
"""

from typing import Any

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, field_validator

from app.api.deps import AdminUser, Conn, RootUser
from app.core.permissions import ROLE_KEYS, ROLES
from app.services import audit, teams, users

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


class AdminIn(BaseModel):
    is_admin: bool


class PersonOut(BaseModel):
    discord_id: str
    name: str
    team_name: str | None
    is_admin: bool
    # Administrateur principal (ADMIN_DISCORD_IDS) : non révocable depuis le site.
    is_root: bool
    has_account: bool
    roles: list[str]


class PermissionsOut(BaseModel):
    roles: list[RoleOut]
    # Les personnes qui ont déjà des droits (administrateurs et titulaires d'un rôle).
    people: list[PersonOut]
    # Le compte connecté peut-il nommer ou retirer des administrateurs ?
    can_manage_admins: bool


def _person_out(row: dict[str, Any]) -> PersonOut:
    return PersonOut(
        discord_id=row["discord_id"],
        name=row["handle"] or row["display_name"],
        team_name=row["team_name"],
        is_admin=row["is_admin"],
        is_root=row["is_root"],
        has_account=row["has_account"],
        roles=list(row["admin_roles"]),
    )


@router.get("/roles")
def list_roles(conn: Conn, admin: AdminUser) -> PermissionsOut:
    return PermissionsOut(
        roles=[
            RoleOut(key=key, label=label, description=description, permissions=sorted(perms))
            for key, (label, description, perms) in ROLES.items()
        ],
        people=[_person_out(row) for row in users.list_people(conn, listed_only=True)],
        can_manage_admins=bool(admin.get("is_root")),
    )


@router.get("/people")
def search_people(
    conn: Conn, _: AdminUser, q: str = Query(min_length=2, max_length=60)
) -> list[PersonOut]:
    """Recherche d'une personne à nommer, par pseudo de fiche ou de compte."""
    return [_person_out(row) for row in users.list_people(conn, query=q.strip())]


@router.put("/people/{discord_id}/roles")
def set_roles(discord_id: str, data: RolesIn, conn: Conn, admin: AdminUser) -> PersonOut:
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
    audit.record(
        conn,
        admin,
        "roles",
        "permissions",
        entity_id=discord_id,
        entity_label=updated["handle"] or updated["display_name"],
        changes=audit.diff(
            {"roles": list(person["admin_roles"])}, {"roles": data.roles}, ("roles",)
        ),
    )
    return _person_out(updated)


@router.put("/people/{discord_id}/admin")
def set_admin(discord_id: str, data: AdminIn, conn: Conn, root: RootUser) -> PersonOut:
    """
    Nomme ou retire un administrateur, sans toucher au `.env` ni redéployer. Réservé aux
    administrateurs principaux (`ADMIN_DISCORD_IDS`), qui eux-mêmes ne sont pas révocables.
    Une personne pas encore connectée (fiche sans compte) est nommée d'avance : elle sera
    administrateur à sa première connexion.
    """
    person = users.get_person(conn, discord_id)
    if person is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Personne introuvable")
    if person["is_root"]:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "Administrateur principal : défini dans la configuration du serveur",
        )
    users.set_admin(conn, discord_id, data.is_admin)
    updated = users.get_person(conn, discord_id)
    assert updated is not None
    audit.record(
        conn,
        root,
        "admin",
        "permissions",
        entity_id=discord_id,
        entity_label=updated["handle"] or updated["display_name"],
        changes=audit.diff(person, updated, ("is_admin",)),
    )
    return _person_out(updated)
