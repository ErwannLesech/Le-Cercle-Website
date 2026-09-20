import re
from datetime import datetime
from typing import Any, Literal
from urllib.parse import urlparse
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator

PostFormat = Literal["article", "video"]
SLUG_PATTERN = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")


def _clean(value: str | None) -> str | None:
    """Retire les espaces ; une chaîne vide devient None."""
    if value is None:
        return None
    value = value.strip()
    return value or None


def _http_url(value: str | None) -> str | None:
    """Accepte uniquement http(s) : rejette `javascript:`, `data:`, etc."""
    value = _clean(value)
    if value is None:
        return None
    parsed = urlparse(value)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError("doit être une adresse http(s) valide")
    return value


MEDIA_PATH = re.compile(r"/media/[0-9a-f]{32}\.\w+")


def _cover_url(value: str | None) -> str | None:
    """Une image de couverture peut aussi venir d'un import (`/media/…`, cf. services/media.py)."""
    value = _clean(value)
    if value is None or MEDIA_PATH.fullmatch(value):
        return value
    return _http_url(value)


class PostIn(BaseModel):
    """Contenu saisi par un administrateur (création et modification)."""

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
    # None = brouillon ; une date future = publication programmée.
    published_at: datetime | None = None
    # Facultatif : généré depuis le titre à la création, inchangé ensuite.
    slug: str | None = Field(default=None, max_length=160)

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
        return _clean(value)

    @field_validator("cover_url", mode="before")
    @classmethod
    def _optional_cover_url(cls, value: str | None) -> str | None:
        return _cover_url(value)

    @field_validator("video_url", mode="before")
    @classmethod
    def _optional_video_url(cls, value: str | None) -> str | None:
        return _http_url(value)

    @field_validator("slug", mode="before")
    @classmethod
    def _slug(cls, value: str | None) -> str | None:
        value = _clean(value)
        if value is not None and not SLUG_PATTERN.fullmatch(value):
            raise ValueError("lettres minuscules, chiffres et tirets uniquement")
        return value

    @field_validator("published_at")
    @classmethod
    def _timezone(cls, value: datetime | None) -> datetime | None:
        if value is not None and value.tzinfo is None:
            raise ValueError("la date doit préciser son fuseau horaire")
        return value

    @model_validator(mode="after")
    def _coherence(self) -> "PostIn":
        self.body = self.body.strip()
        if self.format == "video":
            if not self.video_url:
                raise ValueError("un post vidéo nécessite un lien vidéo")
        else:
            self.video_url = None
            if not self.body:
                raise ValueError("un article nécessite un contenu")
        return self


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
    }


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

    created_at: datetime
    updated_at: datetime

    @classmethod
    def from_row(cls, row: dict[str, Any]) -> "PostAdmin":
        return cls(
            **_summary_fields(row),
            body=row["body"],
            body_en=row["body_en"],
            video_url=row["video_url"],
            created_at=row["created_at"],
            updated_at=row["updated_at"],
        )


class PostPage(BaseModel):
    items: list[PostSummary]
    total: int
