"""
Équipes et joueurs de la structure : saisie en administration et formes affichées.

Un joueur est une personne, pas un compte de jeu : ses comptes Riot vivent dans
`app/models/riot.py` et lui sont rattachés (`riot_accounts.player_id`). La page
Équipes affiche donc un joueur une seule fois, même avec plusieurs comptes.

Le sens de la dépendance est à garder : ce module importe `riot`, jamais
l'inverse — un compte Riot existe sans joueur (membre de la communauté au
classement SoloQ), un joueur existe sans compte Riot (staff, coach).
"""

import re
from datetime import date, datetime
from typing import Any, Literal, get_args
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

from app.models.post import SLUG_PATTERN
from app.models.riot import RiotAccountOut
from app.models.validators import clean, http_url, image_url

# Postes et fonctions d'une fiche joueur. Point isolé : cette liste, la contrainte
# CHECK de `players.position` (app/db/schema.py) et la liste du frontend se
# modifient ensemble (un test vérifie les deux premières).
Position = Literal[
    "top", "jungle", "mid", "adc", "support", "fill", "coach", "manager", "analyst", "other"
]
PLAYER_POSITIONS: tuple[str, ...] = get_args(Position)

# Réseaux d'une fiche joueur, dans l'ordre d'affichage. Twitch y figure (un joueur
# peut streamer sans être un « créateur » du roster, cf. app/models/creator.py).
PlayerSocialNetwork = Literal[
    "twitch", "youtube", "x", "instagram", "tiktok", "discord", "website"
]
PLAYER_SOCIAL_NETWORKS: tuple[str, ...] = get_args(PlayerSocialNetwork)

COUNTRY_CODE = re.compile(r"[A-Za-z]{2}")


# --- Équipes ----------------------------------------------------------------


class TeamIn(BaseModel):
    """Équipe saisie par un administrateur."""

    name: str = Field(max_length=80)
    # Adresse de la fiche ; vide = fabriquée à partir du nom (cf. services/teams.py).
    slug: str | None = Field(default=None, max_length=80)
    game: str = Field(default="League of Legends", max_length=60)
    # Division, ligue ou niveau (« LFL2 », « Académie »…).
    division: str | None = Field(default=None, max_length=60)
    logo_url: str | None = Field(default=None, max_length=500)
    description: str | None = Field(default=None, max_length=500)
    description_en: str | None = Field(default=None, max_length=500)
    sort_order: int = Field(default=0, ge=-10_000, le=10_000)
    is_visible: bool = True

    @field_validator("name")
    @classmethod
    def _name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("le nom est obligatoire")
        return value

    @field_validator("division", "description", "description_en", mode="before")
    @classmethod
    def _optional_text(cls, value: str | None) -> str | None:
        return clean(value)

    @field_validator("logo_url", mode="before")
    @classmethod
    def _optional_logo(cls, value: str | None) -> str | None:
        return image_url(value)

    @field_validator("slug", mode="before")
    @classmethod
    def _slug(cls, value: str | None) -> str | None:
        value = clean(value)
        if value is not None and not SLUG_PATTERN.fullmatch(value):
            raise ValueError("lettres minuscules, chiffres et tirets uniquement")
        return value


# --- Joueurs ----------------------------------------------------------------


class PlayerIn(BaseModel):
    """Fiche joueur ou staff saisie par un administrateur."""

    handle: str = Field(max_length=60)
    # None = joueur sans équipe (staff, joueur en pause).
    team_id: UUID | None = None
    position: Position = "other"
    is_substitute: bool = False
    avatar_url: str | None = Field(default=None, max_length=500)
    # Code pays ISO 3166-1 alpha-2 (« fr »), pour le drapeau.
    country: str | None = Field(default=None, max_length=2)
    description: str | None = Field(default=None, max_length=500)
    description_en: str | None = Field(default=None, max_length=500)
    socials: dict[PlayerSocialNetwork, str] = Field(default_factory=dict)
    # Compte Discord de la personne, s'il est connu (aucune obligation).
    discord_id: str | None = Field(default=None, max_length=20)
    joined_on: date | None = None
    sort_order: int = Field(default=0, ge=-10_000, le=10_000)
    is_visible: bool = True

    @field_validator("handle")
    @classmethod
    def _handle(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("le pseudo est obligatoire")
        return value

    @field_validator("description", "description_en", "discord_id", mode="before")
    @classmethod
    def _optional_text(cls, value: str | None) -> str | None:
        return clean(value)

    @field_validator("avatar_url", mode="before")
    @classmethod
    def _optional_avatar(cls, value: str | None) -> str | None:
        return image_url(value)

    @field_validator("country", mode="before")
    @classmethod
    def _country(cls, value: str | None) -> str | None:
        value = clean(value)
        if value is None:
            return None
        if not COUNTRY_CODE.fullmatch(value):
            raise ValueError("code pays sur 2 lettres (ex. « fr »)")
        return value.lower()

    @field_validator("socials")
    @classmethod
    def _socials(cls, value: dict[str, str]) -> dict[str, str]:
        result: dict[str, str] = {}
        for network in PLAYER_SOCIAL_NETWORKS:  # ordre stable, quel que soit celui de la saisie
            try:
                link = http_url(value.get(network))
            except ValueError:
                raise ValueError(f"{network} : doit être une adresse http(s) valide") from None
            if link:
                result[network] = link
        return result


# --- Affichage --------------------------------------------------------------


def _player_fields(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": row["id"],
        "handle": row["handle"],
        "position": row["position"],
        "is_substitute": row["is_substitute"],
        "avatar_url": row["avatar_url"],
        "country": row["country"],
        "description": row["description"],
        "description_en": row["description_en"],
        "socials": row["socials"],
        "joined_on": row["joined_on"],
        "team_id": row["team_id"],
        "team_name": row.get("team_name"),
    }


class PlayerOut(BaseModel):
    """Joueur tel qu'affiché sur la page Équipes."""

    id: UUID
    handle: str
    position: str
    is_substitute: bool
    avatar_url: str | None
    country: str | None
    description: str | None
    # Affichés à la place du français quand le site est en anglais (repli sur le FR
    # si vide), comme pour les créateurs et les partenaires.
    description_en: str | None
    socials: dict[str, str]
    joined_on: date | None
    team_id: UUID | None
    team_name: str | None
    # Comptes Riot visibles du joueur, compte principal en premier : le premier
    # élément porte le rang à afficher sur sa fiche. Vide pour un membre du staff.
    accounts: list[RiotAccountOut]

    @classmethod
    def from_row(cls, row: dict[str, Any], accounts: list[dict[str, Any]]) -> "PlayerOut":
        return cls(
            **_player_fields(row),
            accounts=[RiotAccountOut.from_row(account) for account in accounts],
        )


class PlayerAdmin(PlayerOut):
    """Vue complète pour l'administration (joueurs masqués inclus)."""

    discord_id: str | None
    sort_order: int
    is_visible: bool
    created_at: datetime

    @classmethod
    def from_row(cls, row: dict[str, Any], accounts: list[dict[str, Any]]) -> "PlayerAdmin":
        return cls(
            **_player_fields(row),
            accounts=[RiotAccountOut.from_row(account) for account in accounts],
            discord_id=row["discord_id"],
            sort_order=row["sort_order"],
            is_visible=row["is_visible"],
            created_at=row["created_at"],
        )


def _team_fields(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": row["id"],
        "slug": row["slug"],
        "name": row["name"],
        "game": row["game"],
        "division": row["division"],
        "logo_url": row["logo_url"],
        "description": row["description"],
        "description_en": row["description_en"],
    }


class TeamOut(BaseModel):
    """Équipe et son effectif, pour la page de présentation."""

    id: UUID
    slug: str
    name: str
    game: str
    division: str | None
    logo_url: str | None
    description: str | None
    description_en: str | None
    players: list[PlayerOut]

    @classmethod
    def from_row(cls, row: dict[str, Any], players: list[PlayerOut]) -> "TeamOut":
        return cls(**_team_fields(row), players=players)


class TeamAdmin(BaseModel):
    """Vue d'administration d'une équipe (sans l'effectif : il a sa propre liste)."""

    id: UUID
    slug: str
    name: str
    game: str
    division: str | None
    logo_url: str | None
    description: str | None
    description_en: str | None
    sort_order: int
    is_visible: bool
    player_count: int
    created_at: datetime

    @classmethod
    def from_row(cls, row: dict[str, Any]) -> "TeamAdmin":
        return cls(
            **_team_fields(row),
            sort_order=row["sort_order"],
            is_visible=row["is_visible"],
            player_count=row["player_count"],
            created_at=row["created_at"],
        )
