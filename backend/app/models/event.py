from datetime import datetime
from typing import Any, Literal, get_args
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator

from app.models.post import SLUG_PATTERN
from app.models.validators import clean, http_url, image_url

# Types d'événement, dans l'ordre d'affichage des filtres. Point isolé : c'est ICI (et dans
# la contrainte CHECK de `events.type`, cf. db/schema.py, et EVENT_TYPES côté frontend,
# data/events.ts) que se modifie la liste.
EventType = Literal["tournament", "internal", "contest", "community"]
EVENT_TYPES: tuple[str, ...] = get_args(EventType)

RegistrationStatus = Literal["soon", "open", "closed"]

# Formats de phase (aligné sur la contrainte CHECK de `event_stages.format`).
# « league » : championnat, tout le monde dans une seule poule (aller ou aller-retour).
StageFormat = Literal["single_elimination", "double_elimination", "round_robin", "league"]
STAGE_FORMATS: tuple[str, ...] = get_args(StageFormat)

# Position d'un match dans une phase (cf. services/brackets.py) : tableau des vainqueurs,
# des perdants, grande finale, ou poule.
BracketSide = Literal["winners", "losers", "final", "group"]
ALLOWED_BRACKETS: dict[str, tuple[str, ...]] = {
    "single_elimination": ("winners",),
    "double_elimination": ("winners", "losers", "final"),
    "round_robin": ("group",),
    "league": ("group",),
}
# Formats dont le classement se déduit des matchs ou se saisit à la main.
TABLE_FORMATS: tuple[str, ...] = ("round_robin", "league")
LEAGUE_GROUP = "A"

# `upcoming` : pas commencé ; `ongoing` : en cours ; `past` : terminé (déduits des dates).
Phase = Literal["upcoming", "ongoing", "past"]

MAX_STAGES = 6
MAX_MATCHES_PER_STAGE = 300
MAX_RESULTS = 64
MAX_PARTICIPANTS_PER_TABLE = 64
MAX_IMAGES = 40


class Match(BaseModel):
    """Un match d'une phase, repéré par ses coordonnées (cf. services/brackets.py)."""

    bracket: BracketSide = "winners"
    # Poule (phase en poules uniquement).
    group_name: str | None = Field(default=None, max_length=40)
    round_no: int = Field(ge=1, le=99)
    match_no: int = Field(ge=1, le=999)
    a_name: str | None = Field(default=None, max_length=80)
    b_name: str | None = Field(default=None, max_length=80)
    a_score: int | None = Field(default=None, ge=0, le=999)
    b_score: int | None = Field(default=None, ge=0, le=999)
    # 'a' / 'b' : vainqueur désigné à la main (forfait…). Ignoré si les scores départagent.
    winner: Literal["a", "b"] | None = None
    is_bye: bool = False

    @field_validator("group_name", "a_name", "b_name", mode="before")
    @classmethod
    def _optional_text(cls, value: str | None) -> str | None:
        return clean(value)

    @property
    def key(self) -> tuple[str, str | None, int, int]:
        return (self.bracket, self.group_name, self.round_no, self.match_no)


class StandingRow(BaseModel):
    name: str = Field(max_length=80)
    played: int = Field(ge=0, le=999)
    wins: int = Field(ge=0, le=999)
    draws: int = Field(ge=0, le=999)
    losses: int = Field(ge=0, le=999)
    score_for: int = Field(ge=0, le=9999)
    score_against: int = Field(ge=0, le=9999)
    points: int = Field(ge=0, le=9999)

    @field_validator("name")
    @classmethod
    def _name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("le nom est obligatoire")
        return value


class GroupStanding(BaseModel):
    group_name: str = Field(max_length=40)
    rows: list[StandingRow] = Field(max_length=MAX_PARTICIPANTS_PER_TABLE)


class StageIn(BaseModel):
    name: str = Field(max_length=80)
    name_en: str | None = Field(default=None, max_length=80)
    format: StageFormat
    matches: list[Match] = Field(default_factory=list, max_length=MAX_MATCHES_PER_STAGE)
    # Classement saisi à la main (compétition rétroactive : on ne retrace pas chaque match).
    # Remplace le classement calculé quand il est renseigné ; poules et championnat seulement.
    manual_standings: list[GroupStanding] = Field(default_factory=list, max_length=16)

    @field_validator("name")
    @classmethod
    def _name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("le nom de la phase est obligatoire")
        return value

    @field_validator("name_en", mode="before")
    @classmethod
    def _optional_name(cls, value: str | None) -> str | None:
        return clean(value)

    @model_validator(mode="after")
    def _matches_fit_format(self) -> "StageIn":
        check_matches(self.format, self.matches)
        check_manual_standings(self.format, self.manual_standings)
        return self


def check_manual_standings(fmt: str, standings: list[GroupStanding]) -> None:
    if not standings:
        return
    if fmt not in TABLE_FORMATS:
        raise ValueError("un classement saisi n'existe qu'en poules ou en championnat")
    names = [standing.group_name for standing in standings]
    if len(set(names)) != len(names):
        raise ValueError("deux classements portent le même nom de poule")
    if fmt == "league" and names != [LEAGUE_GROUP]:
        raise ValueError("un championnat n'a qu'un seul classement")


def check_matches(fmt: str, matches: list[Match]) -> None:
    """Chaque match appartient au format, à une place unique, et les matchs de poule ont leur poule."""
    allowed = ALLOWED_BRACKETS[fmt]
    seen: set[tuple[str, str | None, int, int]] = set()
    for match in matches:
        if match.bracket not in allowed:
            raise ValueError(f"un match « {match.bracket} » n'existe pas en {fmt}")
        if match.key in seen:
            raise ValueError("deux matchs occupent la même place dans la phase")
        seen.add(match.key)
        if fmt in TABLE_FORMATS and not match.group_name:
            raise ValueError("un match de poule doit indiquer sa poule")


class Result(BaseModel):
    """Ligne du podium / classement final."""

    place: int = Field(ge=1, le=999)
    # Plage de places partagée : 5 à 8 pour les quatre équipes sorties en quarts de finale.
    place_to: int | None = Field(default=None, ge=1, le=999)
    name: str = Field(max_length=80)
    detail: str | None = Field(default=None, max_length=80)

    @model_validator(mode="after")
    def _range(self) -> "Result":
        if self.place_to is not None:
            if self.place_to < self.place:
                raise ValueError("la fin de la plage de places ne peut précéder son début")
            if self.place_to == self.place:
                self.place_to = None  # « 5 à 5 » n'est qu'une place
        return self

    @field_validator("name")
    @classmethod
    def _name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("le nom est obligatoire")
        return value

    @field_validator("detail", mode="before")
    @classmethod
    def _optional_detail(cls, value: str | None) -> str | None:
        return clean(value)


class EventImage(BaseModel):
    url: str = Field(max_length=500)
    caption: str | None = Field(default=None, max_length=200)

    @field_validator("url", mode="before")
    @classmethod
    def _url(cls, value: str | None) -> str:
        url = image_url(value)
        if url is None:
            raise ValueError("l'adresse de l'image est obligatoire")
        return url

    @field_validator("caption", mode="before")
    @classmethod
    def _optional_caption(cls, value: str | None) -> str | None:
        return clean(value)


class EventIn(BaseModel):
    """Événement saisi par un administrateur (création et modification, contenu compris)."""

    title: str = Field(max_length=200)
    type: EventType = "tournament"
    # Versions anglaises facultatives : le FR reste obligatoire et fait foi.
    title_en: str | None = Field(default=None, max_length=200)
    summary: str | None = Field(default=None, max_length=400)
    summary_en: str | None = Field(default=None, max_length=400)
    body: str = Field(default="", max_length=50_000)
    body_en: str | None = Field(default=None, max_length=50_000)
    game: str | None = Field(default=None, max_length=60)
    location: str | None = Field(default=None, max_length=120)
    prize: str | None = Field(default=None, max_length=200)
    prize_en: str | None = Field(default=None, max_length=200)
    cover_url: str | None = Field(default=None, max_length=500)
    starts_at: datetime
    # Facultative : sans elle, l'événement dure DEFAULT_DURATION_HOURS (services/events.py).
    ends_at: datetime | None = None
    is_cancelled: bool = False
    registration_status: RegistrationStatus | None = None
    registration_url: str | None = Field(default=None, max_length=500)
    stream_url: str | None = Field(default=None, max_length=500)
    bracket_url: str | None = Field(default=None, max_length=500)
    # false = brouillon (invisible du public).
    is_published: bool = False
    # Facultatif : généré depuis le titre à la création, inchangé ensuite.
    slug: str | None = Field(default=None, max_length=160)
    stages: list[StageIn] = Field(default_factory=list, max_length=MAX_STAGES)
    results: list[Result] = Field(default_factory=list, max_length=MAX_RESULTS)
    images: list[EventImage] = Field(default_factory=list, max_length=MAX_IMAGES)

    @field_validator("title")
    @classmethod
    def _title(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("le titre est obligatoire")
        return value

    @field_validator(
        "title_en",
        "summary",
        "summary_en",
        "body_en",
        "game",
        "location",
        "prize",
        "prize_en",
        mode="before",
    )
    @classmethod
    def _optional_text(cls, value: str | None) -> str | None:
        return clean(value)

    @field_validator("cover_url", mode="before")
    @classmethod
    def _optional_cover_url(cls, value: str | None) -> str | None:
        return image_url(value)

    @field_validator("registration_url", "stream_url", "bracket_url", mode="before")
    @classmethod
    def _optional_link(cls, value: str | None) -> str | None:
        return http_url(value)

    @field_validator("slug", mode="before")
    @classmethod
    def _slug(cls, value: str | None) -> str | None:
        value = clean(value)
        if value is not None and not SLUG_PATTERN.fullmatch(value):
            raise ValueError("lettres minuscules, chiffres et tirets uniquement")
        return value

    @field_validator("starts_at", "ends_at")
    @classmethod
    def _timezone(cls, value: datetime | None) -> datetime | None:
        if value is not None and value.tzinfo is None:
            raise ValueError("la date doit préciser son fuseau horaire")
        return value

    @model_validator(mode="after")
    def _coherence(self) -> "EventIn":
        self.body = self.body.strip()
        if self.ends_at is not None and self.ends_at < self.starts_at:
            raise ValueError("la fin ne peut pas précéder le début")
        if self.registration_status is None:
            self.registration_url = None
        return self


class BracketRequest(BaseModel):
    """Demande de génération du squelette d'une phase à partir de la liste des participants."""

    format: StageFormat
    participants: list[str] = Field(max_length=64)
    # Poules : nombre de poules (phase en poules uniquement).
    groups: int = Field(default=1, ge=1, le=16)
    # Poules et championnat : 1 = matchs aller, 2 = matchs aller et retour.
    legs: Literal[1, 2] = 1

    @field_validator("participants", mode="before")
    @classmethod
    def _participants(cls, value: list[str]) -> list[str]:
        names = [clean(name) for name in value]
        return [name[:80] for name in names if name]

    @model_validator(mode="after")
    def _enough(self) -> "BracketRequest":
        if len(self.participants) < 2:
            raise ValueError("il faut au moins 2 participants")
        if len({name.lower() for name in self.participants}) != len(self.participants):
            raise ValueError("deux participants portent le même nom")
        return self


class PropagateRequest(BaseModel):
    """Tableau à recalculer (vainqueurs avancés, emplacements alimentés) sans l'enregistrer."""

    format: StageFormat
    matches: list[Match] = Field(max_length=MAX_MATCHES_PER_STAGE)

    @model_validator(mode="after")
    def _matches_fit_format(self) -> "PropagateRequest":
        check_matches(self.format, self.matches)
        return self


# --- Sorties ---


class StageOut(StageIn):
    # Classement de chaque poule (phase en poules), déduit des matchs ; vide sinon.
    standings: list[GroupStanding] = Field(default_factory=list)


def _summary_fields(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": row["id"],
        "slug": row["slug"],
        "type": row["type"],
        "title": row["title"],
        "title_en": row["title_en"],
        "summary": row["summary"],
        "summary_en": row["summary_en"],
        "game": row["game"],
        "location": row["location"],
        "cover_url": row["cover_url"],
        "starts_at": row["starts_at"],
        "ends_at": row["ends_at"],
        "is_cancelled": row["is_cancelled"],
        "phase": row["phase"],
        "registration_status": row["registration_status"],
        "stream_url": row["stream_url"],
        "has_bracket": row["has_bracket"],
        "has_results": row["has_results"],
    }


class EventSummary(BaseModel):
    """Aperçu pour les listes (sans le contenu détaillé)."""

    id: UUID
    slug: str
    type: EventType
    title: str
    title_en: str | None
    summary: str | None
    summary_en: str | None
    game: str | None
    location: str | None
    cover_url: str | None
    starts_at: datetime
    # Fin annoncée, ou None (le statut `phase` applique alors la durée par défaut).
    ends_at: datetime | None
    is_cancelled: bool
    phase: Phase
    registration_status: RegistrationStatus | None
    # Lien du stream (live ou replay), pour le bouton « Regarder » du bandeau.
    stream_url: str | None
    # Un bracket / des résultats (podium ou visuels) sont disponibles sur la page de l'événement.
    has_bracket: bool
    has_results: bool

    @classmethod
    def from_row(cls, row: dict[str, Any]) -> "EventSummary":
        return cls(**_summary_fields(row))


class EventDetail(EventSummary):
    body: str
    body_en: str | None
    prize: str | None
    prize_en: str | None
    registration_url: str | None
    bracket_url: str | None
    stages: list[StageOut]
    results: list[Result]
    images: list[EventImage]

    @classmethod
    def from_row(  # type: ignore[override]
        cls,
        row: dict[str, Any],
        stages: list[StageOut],
        results: list[Result],
        images: list[EventImage],
    ) -> "EventDetail":
        return cls(**_detail_fields(row, stages, results, images))


def _detail_fields(
    row: dict[str, Any],
    stages: list[StageOut],
    results: list[Result],
    images: list[EventImage],
) -> dict[str, Any]:
    return {
        **_summary_fields(row),
        "body": row["body"],
        "body_en": row["body_en"],
        "prize": row["prize"],
        "prize_en": row["prize_en"],
        "registration_url": row["registration_url"],
        "bracket_url": row["bracket_url"],
        "stages": stages,
        "results": results,
        "images": images,
    }


class EventAdminSummary(EventSummary):
    """Ligne de la liste d'administration (brouillons inclus)."""

    published_at: datetime | None
    updated_at: datetime

    @classmethod
    def from_row(cls, row: dict[str, Any]) -> "EventAdminSummary":
        return cls(
            **_summary_fields(row), published_at=row["published_at"], updated_at=row["updated_at"]
        )


class EventAdmin(EventDetail):
    """Vue complète pour l'administration."""

    published_at: datetime | None
    created_at: datetime
    updated_at: datetime

    @classmethod
    def from_row(  # type: ignore[override]
        cls,
        row: dict[str, Any],
        stages: list[StageOut],
        results: list[Result],
        images: list[EventImage],
    ) -> "EventAdmin":
        return cls(
            **_detail_fields(row, stages, results, images),
            published_at=row["published_at"],
            created_at=row["created_at"],
            updated_at=row["updated_at"],
        )


class EventPage(BaseModel):
    items: list[EventSummary]
    total: int
