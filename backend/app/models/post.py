import re
from datetime import datetime
from typing import Any, Literal, Self, get_args
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator

from app.models.validators import clean, http_url, image_url

PostFormat = Literal["article", "video"]
# Officielle (équipe, depuis l'administration) ou communauté (joueur certifié, depuis le
# site) : à garder alignées sur la contrainte CHECK de `posts.source` (db/schema.py).
PostSource = Literal["official", "community"]
POST_SOURCES: tuple[str, ...] = get_args(PostSource)
# Cycle de modération d'une actualité de la communauté (cf. `posts.review_status`).
ReviewStatus = Literal["draft", "pending", "approved", "rejected"]
REVIEW_STATUSES: tuple[str, ...] = get_args(ReviewStatus)
MAX_REVIEW_NOTE = 500
SLUG_PATTERN = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")


class PostContent(BaseModel):
    """Contenu éditorial d'une actualité : ce que saisit un administrateur ou un contributeur."""

    title: str = Field(max_length=200)
    format: PostFormat = "article"
    excerpt: str | None = Field(default=None, max_length=400)
    body: str = Field(default="", max_length=50_000)
    # Version anglaise facultative : le FR reste obligatoire et fait foi.
    title_en: str | None = Field(default=None, max_length=200)
    excerpt_en: str | None = Field(default=None, max_length=400)
    body_en: str | None = Field(default=None, max_length=50_000)
    category: str | None = Field(default=None, max_length=60)
    cover_url: str | None = Field(default=None, max_length=500)
    video_url: str | None = Field(default=None, max_length=500)

    @field_validator("title")
    @classmethod
    def _title(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("le titre est obligatoire")
        return value

    @field_validator("excerpt", "category", "title_en", "excerpt_en", "body_en", mode="before")
    @classmethod
    def _optional_text(cls, value: str | None) -> str | None:
        return clean(value)

    @field_validator("cover_url", mode="before")
    @classmethod
    def _optional_cover_url(cls, value: str | None) -> str | None:
        return image_url(value)

    @field_validator("video_url", mode="before")
    @classmethod
    def _optional_video_url(cls, value: str | None) -> str | None:
        return http_url(value)

    @model_validator(mode="after")
    def _coherence(self) -> Self:
        self.body = self.body.strip()
        if self.format == "video":
            if not self.video_url:
                raise ValueError("un post vidéo nécessite un lien vidéo")
        else:
            self.video_url = None
            if not self.body:
                raise ValueError("un article nécessite un contenu")
        return self


class PostIn(PostContent):
    """Contenu saisi par un administrateur (création et modification)."""

    # None = brouillon ; une date future = publication programmée.
    published_at: datetime | None = None
    # Facultatif : généré depuis le titre à la création, inchangé ensuite.
    slug: str | None = Field(default=None, max_length=160)

    @field_validator("slug", mode="before")
    @classmethod
    def _slug(cls, value: str | None) -> str | None:
        value = clean(value)
        if value is not None and not SLUG_PATTERN.fullmatch(value):
            raise ValueError("lettres minuscules, chiffres et tirets uniquement")
        return value

    @field_validator("published_at")
    @classmethod
    def _timezone(cls, value: datetime | None) -> datetime | None:
        if value is not None and value.tzinfo is None:
            raise ValueError("la date doit préciser son fuseau horaire")
        return value


class CommunityPostIn(PostContent):
    """
    Contenu saisi par un contributeur certifié. Ni date ni adresse : la publication et le
    slug relèvent de la modération. `submit` envoie l'actualité à confirmer ; sans lui, elle
    reste un brouillon privé.
    """

    submit: bool = False


class ReviewRejectIn(BaseModel):
    """Refus d'une actualité de la communauté, avec un motif (facultatif) montré à l'auteur."""

    note: str | None = Field(default=None, max_length=MAX_REVIEW_NOTE)

    @field_validator("note", mode="before")
    @classmethod
    def _note(cls, value: str | None) -> str | None:
        return clean(value)


class RatingIn(BaseModel):
    score: int = Field(ge=1, le=5)


class RatingOut(BaseModel):
    """Note d'une actualité : moyenne, nombre de votes, et ce que le visiteur en a fait."""

    average: float | None
    count: int
    # Note du compte connecté (None : visiteur, ou pas encore noté).
    mine: int | None
    # Faux pour l'auteur de l'actualité : il ne la note pas lui-même.
    can_rate: bool


def _summary_fields(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": row["id"],
        "slug": row["slug"],
        "title": row["title"],
        "title_en": row["title_en"],
        "format": row["format"],
        "excerpt": row["excerpt"],
        "excerpt_en": row["excerpt_en"],
        "category": row["category"],
        "cover_url": row["cover_url"],
        "video_thumbnail_url": row["video_thumbnail_url"],
        "published_at": row["published_at"],
        "author": row["author"],
        "source": row["source"],
        "rating_average": _average(row),
        "rating_count": row["rating_count"],
    }


def _average(row: dict[str, Any]) -> float | None:
    """Moyenne arrondie au dixième (le calcul SQL en renvoie bien davantage)."""
    value = row["rating_average"]
    return None if value is None else round(float(value), 1)


class PostSummary(BaseModel):
    """Aperçu pour les listes (sans le corps complet)."""

    id: UUID
    slug: str
    title: str
    # Champs facultatifs affichés à la place du FR quand le site est en
    # anglais (repli sur le FR si vides) : cf. `localizedPost` côté frontend.
    title_en: str | None
    format: PostFormat
    excerpt: str | None
    excerpt_en: str | None
    category: str | None
    cover_url: str | None
    video_thumbnail_url: str | None
    published_at: datetime | None
    author: str | None
    source: PostSource
    # Note moyenne (1 à 5) et nombre de votes ; None tant que personne n'a voté.
    rating_average: float | None
    rating_count: int

    @classmethod
    def from_row(cls, row: dict[str, Any]) -> "PostSummary":
        return cls(**_summary_fields(row))


class PostDetail(PostSummary):
    body: str
    body_en: str | None
    video_url: str | None

    @classmethod
    def from_row(cls, row: dict[str, Any]) -> "PostDetail":
        return cls(
            **_summary_fields(row),
            body=row["body"],
            body_en=row["body_en"],
            video_url=row["video_url"],
        )


class PostAdmin(PostDetail):
    """Vue complète pour l'administration (brouillons inclus)."""

    review_status: ReviewStatus
    review_note: str | None
    submitted_at: datetime | None
    created_at: datetime
    updated_at: datetime

    @classmethod
    def from_row(cls, row: dict[str, Any]) -> "PostAdmin":
        return cls(
            **_summary_fields(row),
            body=row["body"],
            body_en=row["body_en"],
            video_url=row["video_url"],
            review_status=row["review_status"],
            review_note=row["review_note"],
            submitted_at=row["submitted_at"],
            created_at=row["created_at"],
            updated_at=row["updated_at"],
        )


class PostPage(BaseModel):
    items: list[PostSummary]
    total: int
