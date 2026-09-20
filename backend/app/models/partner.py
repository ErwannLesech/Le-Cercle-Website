from datetime import datetime
from typing import Any, Literal, get_args
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

from app.models.validators import clean, http_url, image_url

# Niveaux de partenariat, du plus visible au moins visible. Point isolé : c'est
# ICI (et dans la contrainte CHECK de `partners.tier`, cf. db/schema.py) que se
# modifie la liste si le client en décide autrement. L'ordre sert au tri.
PartnerTier = Literal["title", "official", "supporter"]
PARTNER_TIERS: tuple[str, ...] = get_args(PartnerTier)

MIN_SINCE_YEAR = 1990
MAX_SINCE_YEAR = 2100


class PartnerIn(BaseModel):
    """Fiche partenaire saisie par un administrateur (création et modification)."""

    name: str = Field(max_length=120)
    tier: PartnerTier = "supporter"
    # Secteur d'activité (« Périphériques », « Boissons »…), affiché sous le nom.
    category: str | None = Field(default=None, max_length=60)
    # Versions anglaises facultatives : le FR reste obligatoire et fait foi.
    category_en: str | None = Field(default=None, max_length=60)
    description: str | None = Field(default=None, max_length=500)
    description_en: str | None = Field(default=None, max_length=500)
    logo_url: str | None = Field(default=None, max_length=500)
    # Site de référence du partenaire.
    url: str | None = Field(default=None, max_length=500)
    # Année de début du partenariat (« Partenaire depuis 2025 »).
    since_year: int | None = Field(default=None, ge=MIN_SINCE_YEAR, le=MAX_SINCE_YEAR)
    # Ordre à l'intérieur d'un niveau : le plus petit d'abord, puis par nom.
    sort_order: int = Field(default=0, ge=-10_000, le=10_000)
    # false = masqué du site (contrat terminé, annonce pas encore faite…).
    is_visible: bool = True

    @field_validator("name")
    @classmethod
    def _name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("le nom est obligatoire")
        return value

    @field_validator("category", "category_en", "description", "description_en", mode="before")
    @classmethod
    def _optional_text(cls, value: str | None) -> str | None:
        return clean(value)

    @field_validator("logo_url", mode="before")
    @classmethod
    def _optional_logo_url(cls, value: str | None) -> str | None:
        return image_url(value)

    @field_validator("url", mode="before")
    @classmethod
    def _optional_url(cls, value: str | None) -> str | None:
        return http_url(value)


def _public_fields(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": row["id"],
        "name": row["name"],
        "tier": row["tier"],
        "category": row["category"],
        "category_en": row["category_en"],
        "description": row["description"],
        "description_en": row["description_en"],
        "logo_url": row["logo_url"],
        "url": row["url"],
        "since_year": row["since_year"],
    }


class PartnerOut(BaseModel):
    """Partenaire tel qu'affiché sur le site public."""

    id: UUID
    name: str
    tier: PartnerTier
    category: str | None
    description: str | None
    # Affichés à la place du français quand le site est en anglais (repli sur
    # le FR si vides) : cf. `localizedPartner` côté frontend.
    category_en: str | None
    description_en: str | None
    logo_url: str | None
    url: str | None
    since_year: int | None

    @classmethod
    def from_row(cls, row: dict[str, Any]) -> "PartnerOut":
        return cls(**_public_fields(row))


class PartnerAdmin(PartnerOut):
    """Vue complète pour l'administration (partenaires masqués inclus)."""

    sort_order: int
    is_visible: bool
    created_at: datetime

    @classmethod
    def from_row(cls, row: dict[str, Any]) -> "PartnerAdmin":
        return cls(
            **_public_fields(row),
            sort_order=row["sort_order"],
            is_visible=row["is_visible"],
            created_at=row["created_at"],
        )
