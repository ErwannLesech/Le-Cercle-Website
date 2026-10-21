"""Modèles du coaching (Lot 2, cf. docs/coaching.md) : saisies validées et vues publiques."""

import re
from datetime import date, datetime, time
from typing import Any, Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, Field, field_validator, model_validator

from app.models.application import contact_email
from app.models.validators import clean, http_url, image_url

CoachStatus = Literal["draft", "pending", "active", "suspended"]
EmploymentType = Literal["independent", "structure_employee"]
ReferenceKind = Literal["achievement", "team_coached", "experience"]
ExceptionKind = Literal["block", "extra"]

# Postes de League of Legends qu'un coach peut couvrir, dans l'ordre d'affichage. Point isolé :
# la liste est reprise côté frontend (data/coaching.ts), aucune contrainte en base.
COACH_ROLES: tuple[str, ...] = ("top", "jungle", "mid", "adc", "support")
MAX_LIST_ITEMS = 8
LANGUAGE_CODE = re.compile(r"[a-z]{2}")
SIRET = re.compile(r"\d{14}")

# Statuts d'une réservation qui occupent le créneau (les autres le libèrent).
ACTIVE_BOOKING_STATUSES: tuple[str, ...] = (
    "awaiting_guardian",
    "pending_coach",
    "awaiting_payment",
    "confirmed",
)


def _tags(values: list[str], *, limit: int = 40) -> list[str]:
    result: list[str] = []
    for value in values:
        value = value.strip()
        if not value:
            continue
        if len(value) > limit:
            raise ValueError(f"{limit} caractères au maximum par entrée")
        if value.lower() not in (item.lower() for item in result):
            result.append(value)
    if len(result) > MAX_LIST_ITEMS:
        raise ValueError(f"{MAX_LIST_ITEMS} entrées au maximum")
    return result


class ReferenceIn(BaseModel):
    """Une ligne du palmarès, des équipes coachées ou de l'expérience d'un coach."""

    kind: ReferenceKind
    title: str = Field(max_length=160)
    organisation: str | None = Field(default=None, max_length=120)
    placement: str | None = Field(default=None, max_length=60)
    year: int | None = Field(default=None, ge=2000, le=2100)
    url: str | None = Field(default=None, max_length=500)

    @field_validator("title")
    @classmethod
    def _title(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("le titre est obligatoire")
        return value

    @field_validator("organisation", "placement", mode="before")
    @classmethod
    def _optional_text(cls, value: str | None) -> str | None:
        return clean(value)

    @field_validator("url", mode="before")
    @classmethod
    def _url(cls, value: str | None) -> str | None:
        return http_url(value)


class CoachProfileIn(BaseModel):
    """Profil modifiable par le coach lui-même (ni statut, ni badge, ni lien joueur)."""

    display_name: str = Field(max_length=80)
    headline: str | None = Field(default=None, max_length=160)
    headline_en: str | None = Field(default=None, max_length=160)
    bio: str | None = Field(default=None, max_length=4000)
    bio_en: str | None = Field(default=None, max_length=4000)
    photo_url: str | None = Field(default=None, max_length=500)
    banner_url: str | None = Field(default=None, max_length=500)
    intro_video_url: str | None = Field(default=None, max_length=500)
    languages: list[str] = Field(default_factory=list)
    roles: list[str] = Field(default_factory=list)
    specialties: list[str] = Field(default_factory=list)
    timezone: str = Field(default="Europe/Paris", max_length=60)
    auto_confirm: bool = True
    meeting_url: str | None = Field(default=None, max_length=500)
    siret: str | None = Field(default=None, max_length=20)
    legal_name: str | None = Field(default=None, max_length=160)
    references: list[ReferenceIn] = Field(default_factory=list, max_length=40)

    @field_validator("display_name")
    @classmethod
    def _display_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("le nom affiché est obligatoire")
        return value

    @field_validator("headline", "headline_en", "bio", "bio_en", "legal_name", mode="before")
    @classmethod
    def _optional_text(cls, value: str | None) -> str | None:
        return clean(value)

    @field_validator("photo_url", "banner_url", mode="before")
    @classmethod
    def _image(cls, value: str | None) -> str | None:
        return image_url(value)

    @field_validator("intro_video_url", "meeting_url", mode="before")
    @classmethod
    def _link(cls, value: str | None) -> str | None:
        return http_url(value)

    @field_validator("languages")
    @classmethod
    def _languages(cls, value: list[str]) -> list[str]:
        codes = [code.strip().lower() for code in value if code.strip()]
        if any(not LANGUAGE_CODE.fullmatch(code) for code in codes):
            raise ValueError("langue : code à deux lettres (fr, en…)")
        return _tags(codes, limit=2)

    @field_validator("roles")
    @classmethod
    def _roles(cls, value: list[str]) -> list[str]:
        roles = [role.strip().lower() for role in value if role.strip()]
        if any(role not in COACH_ROLES for role in roles):
            raise ValueError(f"poste inconnu (attendu : {', '.join(COACH_ROLES)})")
        return [role for role in COACH_ROLES if role in roles]

    @field_validator("specialties")
    @classmethod
    def _specialties(cls, value: list[str]) -> list[str]:
        return _tags(value)

    @field_validator("timezone")
    @classmethod
    def _timezone(cls, value: str) -> str:
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError):
            raise ValueError("fuseau horaire inconnu (ex. Europe/Paris)") from None
        return value

    @field_validator("siret", mode="before")
    @classmethod
    def _siret(cls, value: str | None) -> str | None:
        value = clean(value)
        if value is None:
            return None
        digits = re.sub(r"\s+", "", value)
        if not SIRET.fullmatch(digits):
            raise ValueError("SIRET : 14 chiffres")
        return digits


class CoachAdminIn(BaseModel):
    """Champs réservés à l'administration : rattachement, statut, badge, adresse."""

    status: CoachStatus | None = None
    employment_type: EmploymentType | None = None
    is_cercle_member: bool | None = None
    player_id: UUID | None = None
    slug: str | None = Field(default=None, max_length=80)

    @field_validator("slug")
    @classmethod
    def _slug(cls, value: str | None) -> str | None:
        if value is not None and not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", value):
            raise ValueError("adresse : minuscules, chiffres et tirets seulement")
        return value


class CoachCreateIn(CoachAdminIn):
    """Création d'un profil de coach pour un compte existant, par son identifiant Discord."""

    discord_id: str = Field(pattern=r"\d{15,20}")
    display_name: str = Field(max_length=80)


class OfferIn(BaseModel):
    """Une offre de séance. Gratuite tant que le paiement n'est pas ouvert (phase 2)."""

    title: str = Field(max_length=120)
    title_en: str | None = Field(default=None, max_length=120)
    description: str | None = Field(default=None, max_length=2000)
    description_en: str | None = Field(default=None, max_length=2000)
    # Un seul format ouvert pour l'instant : les séances de groupe viennent en phase 3.
    format: Literal["individual"] = "individual"
    duration_minutes: int = Field(ge=15, le=480)
    price_cents: int = Field(default=0, ge=0, le=100_000)
    series_size: int = Field(default=1, ge=1, le=20)
    series_interval_days: int = Field(default=7, ge=1, le=60)
    is_active: bool = True
    sort_order: int = Field(default=0, ge=-10_000, le=10_000)

    @field_validator("title")
    @classmethod
    def _title(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("le titre est obligatoire")
        return value

    @field_validator("title_en", "description", "description_en", mode="before")
    @classmethod
    def _optional_text(cls, value: str | None) -> str | None:
        return clean(value)


class AvailabilityRuleIn(BaseModel):
    weekday: int = Field(ge=0, le=6)
    start_time: time
    end_time: time
    valid_from: date | None = None
    valid_until: date | None = None

    @model_validator(mode="after")
    def _ordered(self) -> "AvailabilityRuleIn":
        if self.end_time <= self.start_time:
            raise ValueError("l'heure de fin doit suivre l'heure de début")
        if self.valid_from and self.valid_until and self.valid_until < self.valid_from:
            raise ValueError("la fin de validité précède son début")
        return self


class ExceptionIn(BaseModel):
    kind: ExceptionKind
    starts_at: datetime
    ends_at: datetime
    note: str | None = Field(default=None, max_length=160)

    @model_validator(mode="after")
    def _ordered(self) -> "ExceptionIn":
        if self.starts_at.tzinfo is None or self.ends_at.tzinfo is None:
            raise ValueError("dates avec fuseau horaire attendues")
        if self.ends_at <= self.starts_at:
            raise ValueError("la fin doit suivre le début")
        return self

    @field_validator("note", mode="before")
    @classmethod
    def _note(cls, value: str | None) -> str | None:
        return clean(value)


class BookingIn(BaseModel):
    """Réservation d'une offre à partir d'un créneau (le premier d'une série éventuelle)."""

    offer_id: UUID
    starts_at: datetime
    # Condition de l'engagement : la charte du coach et les règles du jeu (docs/coaching.md).
    accept_rules: Literal[True]
    note: str | None = Field(default=None, max_length=500)
    # Demandée une seule fois (première réservation) ; ensuite lue sur le compte.
    birth_date: date | None = None
    # Obligatoires pour un élève de moins de 18 ans.
    guardian_name: str | None = Field(default=None, max_length=120)
    guardian_email: str | None = Field(default=None, max_length=200)

    @field_validator("starts_at")
    @classmethod
    def _aware(cls, value: datetime) -> datetime:
        if value.tzinfo is None:
            raise ValueError("date avec fuseau horaire attendue")
        return value

    @field_validator("note", "guardian_name", mode="before")
    @classmethod
    def _optional_text(cls, value: str | None) -> str | None:
        return clean(value)

    @field_validator("guardian_email", mode="before")
    @classmethod
    def _guardian_email(cls, value: str | None) -> str | None:
        value = clean(value)
        if value is not None and contact_email(value) is None:
            raise ValueError("adresse e-mail invalide")
        return value


class CoachingSettingsIn(BaseModel):
    """Réglages du coaching (page d'administration). Toutes les clés sont facultatives."""

    # 1000 = 10 %. Plafonné à 30 % : au-delà, c'est presque sûrement une erreur de saisie.
    commission_bp: int | None = Field(default=None, ge=0, le=3000)
    hold_minutes: int | None = Field(default=None, ge=5, le=120)
    guardian_hold_hours: int | None = Field(default=None, ge=1, le=240)
    min_notice_hours: int | None = Field(default=None, ge=0, le=720)
    free_cancel_hours: int | None = Field(default=None, ge=0, le=720)
    min_age: int | None = Field(default=None, ge=8, le=18)
    price_min_cents: int | None = Field(default=None, ge=0, le=100_000)
    # 0 = pas de plafond.
    price_max_cents: int | None = Field(default=None, ge=0, le=100_000)
    slot_step_minutes: int | None = Field(default=None, ge=15, le=120)
    booking_horizon_days: int | None = Field(default=None, ge=7, le=365)
    max_active_bookings: int | None = Field(default=None, ge=1, le=50)


class GuardianAuthorizationInfo(BaseModel):
    """Ce que voit le représentant légal avant de donner son accord."""

    student_name: str
    guardian_name: str
    expires_at: datetime
    already_authorized: bool
    sessions: list[dict[str, Any]]


class SessionNoteIn(BaseModel):
    content: str = Field(max_length=5000)
    shared_with_student: bool = False

    @field_validator("content")
    @classmethod
    def _content(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("la note est vide")
        return value


class CancelIn(BaseModel):
    reason: str | None = Field(default=None, max_length=200)

    @field_validator("reason", mode="before")
    @classmethod
    def _reason(cls, value: str | None) -> str | None:
        return clean(value)


# --- Vues ----------------------------------------------------------------------------


class ReferenceOut(BaseModel):
    id: UUID
    kind: str
    title: str
    organisation: str | None
    placement: str | None
    year: int | None
    url: str | None
    # true = contrôlée par un administrateur (badge « vérifié » sur le profil).
    verified: bool

    @classmethod
    def from_row(cls, row: dict[str, Any]) -> "ReferenceOut":
        return cls(
            **{
                k: row[k]
                for k in ("id", "kind", "title", "organisation", "placement", "year", "url")
            },
            verified=row["verified_at"] is not None,
        )


class OfferOut(BaseModel):
    id: UUID
    title: str
    title_en: str | None
    description: str | None
    description_en: str | None
    format: str
    duration_minutes: int
    price_cents: int
    series_size: int
    series_interval_days: int
    is_active: bool
    sort_order: int

    @classmethod
    def from_row(cls, row: dict[str, Any]) -> "OfferOut":
        return cls(**{name: row[name] for name in cls.model_fields})


class CoachCardOut(BaseModel):
    """Coach tel qu'affiché dans la liste publique."""

    slug: str
    display_name: str
    headline: str | None
    headline_en: str | None
    photo_url: str | None
    languages: list[str]
    roles: list[str]
    specialties: list[str]
    # Transparence (loyauté des plateformes) : lien avec Le Cercle, statut professionnel.
    is_cercle_member: bool
    is_professional: bool
    # Offre la moins chère, et première disponibilité réservable (None = aucune sur l'horizon).
    min_price_cents: int | None
    min_duration_minutes: int | None
    next_slot: datetime | None
    verified_references: int

    @classmethod
    def from_row(
        cls,
        row: dict[str, Any],
        offers: list[dict[str, Any]],
        next_slot: datetime | None,
        verified_references: int,
    ) -> "CoachCardOut":
        return cls(
            slug=row["slug"],
            display_name=row["display_name"],
            headline=row["headline"],
            headline_en=row["headline_en"],
            photo_url=row["photo_url"] or row["user_avatar_url"],
            languages=list(row["languages"]),
            roles=list(row["roles"]),
            specialties=list(row["specialties"]),
            is_cercle_member=row["is_cercle_member"],
            is_professional=bool(row["siret"]),
            min_price_cents=min((o["price_cents"] for o in offers), default=None),
            min_duration_minutes=min((o["duration_minutes"] for o in offers), default=None),
            next_slot=next_slot,
            verified_references=verified_references,
        )


class CoachProfileOut(CoachCardOut):
    """Page d'un coach : la carte, plus présentation, palmarès et offres."""

    bio: str | None
    bio_en: str | None
    banner_url: str | None
    intro_video_url: str | None
    legal_name: str | None
    timezone: str
    references: list[ReferenceOut]
    offers: list[OfferOut]

    @classmethod
    def build(
        cls,
        row: dict[str, Any],
        offers: list[dict[str, Any]],
        references: list[dict[str, Any]],
        next_slot: datetime | None,
    ) -> "CoachProfileOut":
        card = CoachCardOut.from_row(
            row, offers, next_slot, sum(1 for r in references if r["verified_at"])
        )
        return cls(
            **card.model_dump(),
            bio=row["bio"],
            bio_en=row["bio_en"],
            banner_url=row["banner_url"],
            intro_video_url=row["intro_video_url"],
            legal_name=row["legal_name"],
            timezone=row["timezone"],
            references=[ReferenceOut.from_row(r) for r in references],
            offers=[OfferOut.from_row(o) for o in offers],
        )


class CoachSelfOut(CoachProfileOut):
    """Vue du coach sur son propre profil : statut, réglages privés et ce qui manque."""

    id: UUID
    status: str
    employment_type: str
    siret: str | None
    auto_confirm: bool
    meeting_url: str | None
    missing: list[str]

    @classmethod
    def build_self(
        cls,
        row: dict[str, Any],
        offers: list[dict[str, Any]],
        references: list[dict[str, Any]],
        missing: list[str],
    ) -> "CoachSelfOut":
        base = CoachProfileOut.build(row, offers, references, None)
        return cls(
            **base.model_dump(),
            id=row["id"],
            status=row["status"],
            employment_type=row["employment_type"],
            siret=row["siret"],
            auto_confirm=row["auto_confirm"],
            meeting_url=row["meeting_url"],
            missing=missing,
        )


class CoachAdminOut(BaseModel):
    id: UUID
    slug: str
    display_name: str
    discord_id: str
    status: str
    employment_type: str
    is_cercle_member: bool
    player_id: UUID | None
    siret: str | None
    legal_name: str | None
    created_at: datetime

    @classmethod
    def from_row(cls, row: dict[str, Any]) -> "CoachAdminOut":
        return cls(**{name: row[name] for name in cls.model_fields})


class BookingOut(BaseModel):
    """Une séance, vue par l'élève (et, avec `for_coach`, par le coach ou l'administration)."""

    id: UUID
    series_id: UUID | None
    series_index: int
    starts_at: datetime
    ends_at: datetime
    status: str
    held_until: datetime | None
    offer_title: str
    offer_title_en: str | None
    duration_minutes: int
    coach_slug: str
    coach_name: str
    coach_photo_url: str | None
    price_cents: int
    # Le lien de visio n'est donné qu'une fois la séance confirmée.
    meeting_url: str | None
    cancelled_by: str | None
    cancel_reason: str | None
    session_note: str | None
    # Côté coach et administration seulement :
    student_name: str | None = None
    student_avatar_url: str | None = None
    student_note: str | None = None
    commission_cents: int | None = None
    coach_net_cents: int | None = None

    @classmethod
    def from_row(cls, row: dict[str, Any], *, for_coach: bool = False) -> "BookingOut":
        data = {name: row[name] for name in cls.model_fields if name in row}
        data["meeting_url"] = row["meeting_url"] if row["status"] == "confirmed" else None
        shared = row["session_note_shared"]
        data["session_note"] = row["session_note"] if (for_coach or shared) else None
        if for_coach:
            data.update(
                student_name=row["student_name"],
                student_avatar_url=row["student_avatar_url"],
                student_note=row["student_note"],
                commission_cents=row["commission_cents"],
                coach_net_cents=row["coach_net_cents"],
            )
        return cls(**data)


class BookingCreatedOut(BaseModel):
    bookings: list[BookingOut]
    # Accord parental demandé : l'e-mail est-il bien parti ? None = pas de demande nécessaire.
    guardian_email_sent: bool | None


class RuleOut(BaseModel):
    id: UUID
    weekday: int
    start_time: time
    end_time: time
    valid_from: date | None
    valid_until: date | None


class ExceptionOut(BaseModel):
    id: UUID
    kind: str
    starts_at: datetime
    ends_at: datetime
    note: str | None


class AvailabilityOut(BaseModel):
    timezone: str
    rules: list[RuleOut]
    exceptions: list[ExceptionOut]


class SlotsOut(BaseModel):
    timezone: str
    # Débuts de séance en UTC ; le frontend les affiche dans le fuseau de l'élève.
    starts: list[datetime]
    duration_minutes: int
