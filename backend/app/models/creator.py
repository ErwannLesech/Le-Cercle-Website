import re
from datetime import datetime
from typing import Any, Literal, get_args
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

from app.models.validators import clean, http_url, image_url

# Réseaux (hors Twitch) qu'un créateur peut renseigner, dans l'ordre d'affichage.
# Point isolé : c'est ICI (et dans SOCIAL_NETWORKS côté frontend, data/creators.ts)
# que se modifie la liste ; aucune contrainte en base, la colonne `socials` est un jsonb.
SocialNetwork = Literal["youtube", "x", "instagram", "tiktok", "discord", "website"]
SOCIAL_NETWORKS: tuple[str, ...] = get_args(SocialNetwork)

# Identifiant d'une chaîne Twitch (la partie de l'adresse après twitch.tv/).
TWITCH_LOGIN = re.compile(r"[A-Za-z0-9_]{3,25}")
TWITCH_CHANNEL_URL = re.compile(
    r"(?:https?://)?(?:www\.|m\.)?twitch\.tv/([A-Za-z0-9_]+)/?", re.IGNORECASE
)


def twitch_login(value: str) -> str:
    """
    Identifiant de chaîne normalisé (minuscules). Accepte aussi `@pseudo` ou l'adresse
    de la chaîne collée telle quelle : `https://www.twitch.tv/Pseudo`.
    """
    value = value.strip().lstrip("@")
    url = TWITCH_CHANNEL_URL.fullmatch(value)
    if url:
        value = url.group(1)
    if not TWITCH_LOGIN.fullmatch(value):
        raise ValueError("identifiant de chaîne Twitch invalide (3 à 25 lettres, chiffres ou _)")
    return value.lower()


class CreatorIn(BaseModel):
    """Fiche créateur saisie par un administrateur (création et modification)."""

    handle: str = Field(max_length=60)
    # Chaîne Twitch : obligatoire (DAT §4.1.5), l'adresse publique en est dérivée.
    twitch_login: str = Field(max_length=200)
    avatar_url: str | None = Field(default=None, max_length=500)
    game: str | None = Field(default=None, max_length=60)
    # Spécialité affichée sous le pseudo (« Streamer », « Vidéaste »…) ; version anglaise facultative.
    role: str | None = Field(default=None, max_length=60)
    role_en: str | None = Field(default=None, max_length=60)
    description: str | None = Field(default=None, max_length=500)
    description_en: str | None = Field(default=None, max_length=500)
    # Autres réseaux ; une adresse vide est ignorée.
    socials: dict[SocialNetwork, str] = Field(default_factory=dict)
    # Ordre dans le roster : le plus petit d'abord, puis par pseudo.
    sort_order: int = Field(default=0, ge=-10_000, le=10_000)
    # false = masqué du site (pas encore annoncé, collaboration terminée…).
    is_visible: bool = True

    @field_validator("handle")
    @classmethod
    def _handle(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("le pseudo est obligatoire")
        return value

    @field_validator("twitch_login")
    @classmethod
    def _twitch_login(cls, value: str) -> str:
        return twitch_login(value)

    @field_validator("game", "role", "role_en", "description", "description_en", mode="before")
    @classmethod
    def _optional_text(cls, value: str | None) -> str | None:
        return clean(value)

    @field_validator("avatar_url", mode="before")
    @classmethod
    def _optional_avatar_url(cls, value: str | None) -> str | None:
        return image_url(value)

    @field_validator("socials")
    @classmethod
    def _socials(cls, value: dict[str, str]) -> dict[str, str]:
        result: dict[str, str] = {}
        for network in SOCIAL_NETWORKS:  # ordre stable, quel que soit celui de la saisie
            try:
                link = http_url(value.get(network))
            except ValueError:
                raise ValueError(f"{network} : doit être une adresse http(s) valide") from None
            if link:
                result[network] = link
        return result


def _public_fields(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": row["id"],
        "handle": row["handle"],
        "twitch_login": row["twitch_login"],
        "avatar_url": row["avatar_url"],
        "game": row["game"],
        "role": row["role"],
        "role_en": row["role_en"],
        "description": row["description"],
        "description_en": row["description_en"],
        "socials": row["socials"],
        "is_live": row["is_live"],
    }


class CreatorOut(BaseModel):
    """Créateur tel qu'affiché sur le site public."""

    id: UUID
    handle: str
    twitch_login: str
    avatar_url: str | None
    game: str | None
    role: str | None
    description: str | None
    # Affichés à la place du français quand le site est en anglais (repli sur le FR
    # si vides) : cf. `localizedCreator` côté frontend.
    role_en: str | None
    description_en: str | None
    socials: dict[str, str]
    is_live: bool

    @classmethod
    def from_row(cls, row: dict[str, Any]) -> "CreatorOut":
        return cls(**_public_fields(row))


class CreatorAdmin(CreatorOut):
    """Vue complète pour l'administration (créateurs masqués inclus)."""

    sort_order: int
    is_visible: bool
    # true = la chaîne est abonnée aux événements Twitch : le badge « En direct » se
    # met à jour tout seul. false = suivi inactif (Twitch non configuré, chaîne
    # introuvable, abonnement refusé…), cf. docs/createurs-twitch.md.
    twitch_tracking: bool
    created_at: datetime

    @classmethod
    def from_row(cls, row: dict[str, Any]) -> "CreatorAdmin":
        return cls(
            **_public_fields(row),
            sort_order=row["sort_order"],
            is_visible=row["is_visible"],
            twitch_tracking=is_tracked(row),
            created_at=row["created_at"],
        )


class LiveState(BaseModel):
    """Bascule manuelle du badge (test de l'affichage, ou badge resté bloqué)."""

    is_live: bool


def is_tracked(row: dict[str, Any]) -> bool:
    """Les deux abonnements EventSub (début et fin de live) sont en place."""
    return bool(
        row["twitch_user_id"] and row["twitch_sub_online_id"] and row["twitch_sub_offline_id"]
    )
