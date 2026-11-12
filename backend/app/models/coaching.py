"""
Saisies du coaching (élève, coach, administration). Les réponses sont fabriquées
explicitement dans app/api/coaching*.py : une réponse publique ne contient JAMAIS
`discord_private`, `visio_url`, `siret`, `stripe_account_id`, l'identité des réservants ni
une date de naissance (cahier des charges, section 10).
"""

import re
from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator

from app.models.validators import clean, http_url, image_url
from app.services.coaching_rules import is_valid_timezone

SLUG = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
EMAIL = re.compile(r"[^@\s]{1,64}@[^@\s]{1,190}\.[A-Za-z]{2,24}")
LANGUAGE = re.compile(r"[a-z]{2}")
CoachRole = Literal["top", "jungle", "mid", "adc", "support"]
SessionType = Literal["individual", "duo", "team", "coach_training"]


def email_address(value: str | None) -> str | None:
    value = clean(value)
    if value is None:
        return None
    if not EMAIL.fullmatch(value):
        raise ValueError("adresse e-mail invalide")
    return value.lower()


def siret_number(value: str | None) -> str | None:
    """14 chiffres, clé de Luhn (sauf les établissements de La Poste, SIREN 356000000)."""
    value = clean(value)
    if value is None:
        return None
    value = value.replace(" ", "")
    if not re.fullmatch(r"\d{14}", value):
        raise ValueError("un SIRET compte 14 chiffres")
    if value.startswith("356000000"):
        return value
    total = 0
    for index, char in enumerate(reversed(value)):
        digit = int(char) * (2 if index % 2 else 1)
        total += digit - 9 if digit > 9 else digit
    if total % 10:
        raise ValueError("ce SIRET n'est pas valide (clé de contrôle)")
    return value


def slug_value(value: str) -> str:
    value = value.strip().lower()
    if not SLUG.fullmatch(value):
        raise ValueError("lettres minuscules, chiffres et tirets uniquement")
    return value


def mask_siret(value: str | None) -> str | None:
    return f"{value[:3]} ••• ••• {value[-5:]}" if value else None


class SettingsIn(BaseModel):
    commission_bps: int = Field(ge=0, le=5000)
    min_price_cents: int = Field(ge=100, le=1_000_000)
    max_price_cents: int | None = Field(default=None, ge=100, le=10_000_000)
    booking_horizon_days: int = Field(ge=1, le=365)
    min_notice_hours: int = Field(ge=0, le=24 * 14)
    refund_deadline_hours: int = Field(ge=0, le=24 * 14)
    hold_minutes: int = Field(ge=30, le=24 * 60)
    parent_hold_hours: int = Field(ge=1, le=24 * 7)
    max_upcoming_per_student: int = Field(ge=1, le=50)


class CoachCreateIn(BaseModel):
    user_id: UUID
    slug: str = Field(min_length=2, max_length=80)
    display_name: str | None = Field(default=None, max_length=64)
    # Facultatif : transmis à Stripe à la création du compte connecté, jamais stocké.
    email: str | None = Field(default=None, max_length=254)

    _slug = field_validator("slug")(lambda cls, v: slug_value(v))
    _email = field_validator("email")(lambda cls, v: email_address(v))
    _name = field_validator("display_name")(lambda cls, v: clean(v))


class CoachSlugIn(BaseModel):
    slug: str = Field(min_length=2, max_length=80)
    _slug = field_validator("slug")(lambda cls, v: slug_value(v))


class CoachStatusIn(BaseModel):
    status: Literal["draft", "pending", "active", "suspended"]
    reason: str | None = Field(default=None, max_length=500)


class CoachBadgeIn(BaseModel):
    member_badge: bool


class StripeAccountIn(BaseModel):
    email: str | None = Field(default=None, max_length=254)
    _email = field_validator("email")(lambda cls, v: email_address(v))


LinkKind = Literal["website", "instagram", "x", "youtube", "twitch", "tiktok"]


class CoachLinkIn(BaseModel):
    """Lien public du coach (site, réseaux) : adresse http(s) uniquement."""

    kind: LinkKind
    url: str = Field(max_length=500)
    _url = field_validator("url")(lambda cls, v: http_url(v))


def _tags(values: list[str], length: int) -> list[str]:
    """Étiquettes nettoyées, coupées à `length`, sans doublon (casse ignorée)."""
    result: list[str] = []
    for item in values:
        text = item.strip()[:length]
        if text and text.lower() not in (r.lower() for r in result):
            result.append(text)
    return result


class ProfileIn(BaseModel):
    display_name: str = Field(min_length=1, max_length=64)
    tagline: str | None = Field(default=None, max_length=160)
    bio: str | None = Field(default=None, max_length=4000)
    roles: list[CoachRole] = Field(default_factory=list, max_length=5)
    languages: list[str] = Field(default_factory=list, max_length=8)
    specialties: list[str] = Field(default_factory=list, max_length=8)
    audience: list[str] = Field(default_factory=list, max_length=6)
    players_coached: list[str] = Field(default_factory=list, max_length=12)
    prerequisites: str | None = Field(default=None, max_length=600)
    links: list[CoachLinkIn] = Field(default_factory=list, max_length=6)
    location: str | None = Field(default=None, max_length=80)
    timezone: str = Field(default="Europe/Paris", max_length=64)
    buffer_minutes: int = Field(default=0, ge=0, le=120)
    photo_url: str | None = Field(default=None, max_length=500)
    banner_url: str | None = Field(default=None, max_length=500)
    siret: str | None = Field(default=None, max_length=20)
    discord_private: str | None = Field(default=None, max_length=64)
    visio_url: str | None = Field(default=None, max_length=500)

    @field_validator("display_name")
    @classmethod
    def _name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("obligatoire")
        return value

    @field_validator("tagline", "bio", "location", "discord_private", "prerequisites")
    @classmethod
    def _text(cls, value: str | None) -> str | None:
        return clean(value)

    @field_validator("roles")
    @classmethod
    def _roles(cls, value: list[str]) -> list[str]:
        order = ("top", "jungle", "mid", "adc", "support")
        return [role for role in order if role in value]

    @field_validator("languages")
    @classmethod
    def _languages(cls, value: list[str]) -> list[str]:
        result = []
        for item in value:
            code = item.strip().lower()
            if not LANGUAGE.fullmatch(code):
                raise ValueError("code de langue à deux lettres (fr, en…)")
            if code not in result:
                result.append(code)
        return result

    @field_validator("specialties", "audience")
    @classmethod
    def _specialties(cls, value: list[str]) -> list[str]:
        return _tags(value, 40)

    @field_validator("players_coached")
    @classmethod
    def _players(cls, value: list[str]) -> list[str]:
        return _tags(value, 60)

    @field_validator("timezone")
    @classmethod
    def _timezone(cls, value: str) -> str:
        if not is_valid_timezone(value):
            raise ValueError("fuseau horaire inconnu")
        return value

    @field_validator("buffer_minutes")
    @classmethod
    def _buffer(cls, value: int) -> int:
        if value % 5:
            raise ValueError("par tranches de 5 minutes")
        return value

    _images = field_validator("photo_url", "banner_url")(lambda cls, v: image_url(v))
    _visio = field_validator("visio_url")(lambda cls, v: http_url(v))
    _siret = field_validator("siret")(lambda cls, v: siret_number(v))


class ReferenceIn(BaseModel):
    id: UUID | None = None
    team_or_org: str = Field(min_length=1, max_length=120)
    role: str | None = Field(default=None, max_length=80)
    period: str | None = Field(default=None, max_length=60)
    result: str | None = Field(default=None, max_length=160)
    url: str | None = Field(default=None, max_length=500)

    _texts = field_validator("team_or_org", "role", "period", "result")(lambda cls, v: clean(v))
    _url = field_validator("url")(lambda cls, v: http_url(v))


class ReferencesIn(BaseModel):
    references: list[ReferenceIn] = Field(max_length=12)


class MethodStepIn(BaseModel):
    title: str = Field(min_length=1, max_length=80)
    body: str | None = Field(default=None, max_length=600)

    _texts = field_validator("title", "body")(lambda cls, v: clean(v))


class MethodStepsIn(BaseModel):
    steps: list[MethodStepIn] = Field(max_length=8)


class OfferIn(BaseModel):
    title: str = Field(min_length=1, max_length=80)
    description: str | None = Field(default=None, max_length=600)
    duration_minutes: int = Field(ge=30, le=480)
    price_cents: int = Field(gt=0, le=10_000_000)
    session_type: SessionType = "individual"
    max_participants: int = Field(default=1, ge=1, le=10)
    active: bool = True
    position: int = Field(default=0, ge=0, le=100)

    _texts = field_validator("title", "description")(lambda cls, v: clean(v))

    @field_validator("duration_minutes")
    @classmethod
    def _duration(cls, value: int) -> int:
        if value % 30:
            raise ValueError("par tranches de 30 minutes")
        return value

    @model_validator(mode="after")
    def _participants(self) -> "OfferIn":
        if self.session_type in ("individual", "coach_training"):
            self.max_participants = 1
        elif self.session_type == "duo":
            self.max_participants = 2
        elif self.max_participants < 2:
            raise ValueError("une séance en équipe réunit au moins 2 participants")
        return self


class SlotIn(BaseModel):
    """Une plage de l'agenda, en heure locale du coach (minutes depuis minuit)."""

    date_local: date
    start_local: int = Field(ge=0, le=1440)
    end_local: int = Field(ge=0, le=1440)


class WeekIn(BaseModel):
    """Toutes les plages d'une semaine (`week` : n'importe quel jour de la semaine)."""

    week: date
    slots: list[SlotIn] = Field(max_length=7 * 48)


class CopyWeekIn(BaseModel):
    """Copier la semaine `from_week` vers chacune des semaines `to_weeks`."""

    from_week: date
    to_weeks: list[date] = Field(min_length=1, max_length=12)


class BookingIn(BaseModel):
    coach_slug: str = Field(max_length=80)
    offer_id: UUID
    starts_at: datetime
    note: str | None = Field(default=None, max_length=1000)
    participants: list[str] = Field(default_factory=list, max_length=9)
    accept_terms: bool = False
    no_account_sharing: bool = False
    lol_account: bool = False
    withdrawal_ack: bool = False
    non_refundable_ack: bool = False
    birth_date: date | None = None
    parent_email: str | None = Field(default=None, max_length=254)

    _email = field_validator("parent_email")(lambda cls, v: email_address(v))

    @field_validator("starts_at")
    @classmethod
    def _aware(cls, value: datetime) -> datetime:
        if value.tzinfo is None:
            raise ValueError("heure sans fuseau")
        return value

    @field_validator("participants")
    @classmethod
    def _participants(cls, value: list[str]) -> list[str]:
        return [item.strip()[:64] for item in value if item.strip()]


class CancelIn(BaseModel):
    reason: str | None = Field(default=None, max_length=500)


class AdminCancelIn(BaseModel):
    reason: str = Field(min_length=1, max_length=500)
    # None = remboursement total de ce qui reste.
    amount_cents: int | None = Field(default=None, gt=0)


class RefundIn(BaseModel):
    reason: str = Field(min_length=1, max_length=500)
    amount_cents: int | None = Field(default=None, gt=0)


class CloseIn(BaseModel):
    outcome: Literal["completed", "no_show_student"]
    report: str | None = Field(default=None, max_length=5000)


class ReportIn(BaseModel):
    report: str | None = Field(default=None, max_length=5000)


class ConsentAcceptIn(BaseModel):
    """Le représentant coche et clique : jamais d'accord à la simple ouverture du lien."""

    accept: Literal[True]
