from typing import Any
from uuid import UUID

from pydantic import BaseModel

from app.core.permissions import permissions_of


class UserOut(BaseModel):
    id: UUID
    display_name: str
    avatar_url: str | None
    banner_url: str | None
    is_admin: bool
    # Rôles d'administration et permissions effectives (toutes pour un administrateur) :
    # le frontend ne s'en sert que pour AFFICHER les rubriques, l'API refuse de toute façon.
    admin_roles: list[str]
    permissions: list[str]
    # Fiche joueur certifiée : peut écrire des actualités de la communauté (modérées).
    can_contribute: bool
    locale: str
    theme: str
    # Coaching : visible pour ce compte (public, ou bêta privée), et profil de coach existant.
    coaching_access: bool = False
    is_coach: bool = False

    @classmethod
    def from_row(cls, row: dict[str, Any]) -> "UserOut":
        return cls(
            id=row["id"],
            display_name=row["display_name"],
            avatar_url=row["avatar_url"],
            banner_url=row["banner_url"],
            is_admin=row["is_admin"],
            admin_roles=list(row["admin_roles"] or []),
            permissions=sorted(permissions_of(row)),
            can_contribute=row["can_contribute"],
            locale=row["locale"],
            theme=row["theme"],
        )


class MeOut(BaseModel):
    # None = visiteur non connecté (réponse 200, pas d'erreur dans la console du navigateur).
    user: UserOut | None


class PendingSignupOut(BaseModel):
    """
    Profil Discord en attente de consentement (cf. app/core/security.py) : juste de
    quoi personnaliser la page de confirmation (« Bonjour, … »), rien d'autre.
    """

    display_name: str
    avatar_url: str | None
