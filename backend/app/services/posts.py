"""
Publications (table `posts`) : lecture publique et gestion par l'administration.

Toutes les fonctions prennent `kind` ('news' aujourd'hui, 'event' plus tard) :
la table sert aux deux, l'espace d'administration pourra donc s'étendre aux
événements sans changer ce module.
"""

import re
import unicodedata
from typing import Any, Literal
from uuid import UUID

import psycopg
from psycopg.errors import UniqueViolation

from app.models.post import PostIn
from app.services import video_meta

Kind = Literal["news", "event"]
StatusFilter = Literal["all", "draft", "published"]

SLUG_MAX_LENGTH = 160
MAX_SLUG_ATTEMPTS = 50

# Auteur affiché = pseudo du compte ; NULL si le compte a été supprimé.
SELECT_POST = """
    SELECT p.id, p.slug, p.title, p.title_en, p.format, p.excerpt, p.excerpt_en, p.category,
           p.cover_url, p.published_at, p.body, p.body_en, p.video_url, p.video_thumbnail_url,
           p.created_at, p.updated_at, u.display_name AS author
    FROM posts p
    LEFT JOIN users u ON u.id = p.author_id
"""
PUBLISHED = "p.published_at IS NOT NULL AND p.published_at <= now()"


class SlugTaken(Exception):
    """L'adresse (slug) demandée explicitement est déjà utilisée par un autre post."""


def slugify(text: str) -> str:
    """« Le Cercle ouvre sa saison 2026 ! » → « le-cercle-ouvre-sa-saison-2026 »."""
    ascii_text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-z0-9]+", "-", ascii_text.lower()).strip("-")
    slug = slug[:SLUG_MAX_LENGTH].strip("-")
    return slug or "post"


def candidate_slug(base: str, attempt: int) -> str:
    if attempt == 1:
        return base
    suffix = f"-{attempt}"
    return base[: SLUG_MAX_LENGTH - len(suffix)].strip("-") + suffix


# --- Lecture publique --------------------------------------------------------


def list_published(
    conn: psycopg.Connection,
    kind: Kind,
    fmt: str | None,
    limit: int,
    offset: int,
) -> tuple[list[dict[str, Any]], int]:
    where = f"p.kind = %(kind)s AND {PUBLISHED} AND (%(fmt)s::text IS NULL OR p.format = %(fmt)s)"
    params = {"kind": kind, "fmt": fmt, "limit": limit, "offset": offset}
    rows = conn.execute(
        f"{SELECT_POST} WHERE {where} ORDER BY p.published_at DESC, p.id LIMIT %(limit)s "
        "OFFSET %(offset)s",
        params,
    ).fetchall()
    total = conn.execute(f"SELECT count(*) AS n FROM posts p WHERE {where}", params).fetchone()
    return rows, total["n"] if total else 0


def get_published(conn: psycopg.Connection, kind: Kind, slug: str) -> dict[str, Any] | None:
    return conn.execute(
        f"{SELECT_POST} WHERE p.kind = %s AND p.slug = %s AND {PUBLISHED}", (kind, slug)
    ).fetchone()


# --- Administration ----------------------------------------------------------


def list_admin(conn: psycopg.Connection, kind: Kind, status: StatusFilter) -> list[dict[str, Any]]:
    condition = {
        "all": "TRUE",
        "draft": "p.published_at IS NULL",
        "published": "p.published_at IS NOT NULL",
    }[status]
    return conn.execute(
        f"{SELECT_POST} WHERE p.kind = %s AND {condition} ORDER BY p.updated_at DESC", (kind,)
    ).fetchall()


def get_admin(conn: psycopg.Connection, kind: Kind, post_id: UUID) -> dict[str, Any] | None:
    return conn.execute(
        f"{SELECT_POST} WHERE p.kind = %s AND p.id = %s", (kind, post_id)
    ).fetchone()


def create(conn: psycopg.Connection, kind: Kind, data: PostIn, author_id: UUID) -> dict[str, Any]:
    """
    Crée un post. Sans slug demandé, il vient du titre et reçoit un suffixe
    numérique si l'adresse existe déjà ; avec un slug explicite déjà pris,
    lève `SlugTaken`.
    """
    base = data.slug or slugify(data.title)
    attempts = 1 if data.slug else MAX_SLUG_ATTEMPTS
    for attempt in range(1, attempts + 1):
        try:
            with conn.transaction():  # point de sauvegarde : l'échec n'annule pas le reste
                row = conn.execute(
                    """
                    INSERT INTO posts (kind, format, slug, title, title_en, excerpt, excerpt_en,
                                       body, body_en, category, cover_url, video_url,
                                       video_thumbnail_url, published_at, author_id)
                    VALUES (%(kind)s, %(format)s, %(slug)s, %(title)s, %(title_en)s, %(excerpt)s,
                            %(excerpt_en)s, %(body)s, %(body_en)s, %(category)s, %(cover_url)s,
                            %(video_url)s, %(video_thumbnail_url)s, %(published_at)s,
                            %(author_id)s)
                    RETURNING id
                    """,
                    {
                        **_fields(data),
                        "kind": kind,
                        "slug": candidate_slug(base, attempt),
                        "author_id": author_id,
                    },
                ).fetchone()
        except UniqueViolation:
            continue
        conn.commit()
        assert row is not None
        created = get_admin(conn, kind, row["id"])
        assert created is not None
        return created
    raise SlugTaken(base)


def update(
    conn: psycopg.Connection, kind: Kind, post_id: UUID, data: PostIn
) -> dict[str, Any] | None:
    """Modifie un post ; le slug ne change que s'il est explicitement fourni."""
    try:
        with conn.transaction():
            row = conn.execute(
                """
                UPDATE posts
                SET format = %(format)s, title = %(title)s, title_en = %(title_en)s,
                    excerpt = %(excerpt)s, excerpt_en = %(excerpt_en)s, body = %(body)s,
                    body_en = %(body_en)s, category = %(category)s, cover_url = %(cover_url)s,
                    video_url = %(video_url)s, video_thumbnail_url = %(video_thumbnail_url)s,
                    published_at = %(published_at)s, slug = COALESCE(%(slug)s, slug),
                    updated_at = now()
                WHERE id = %(id)s AND kind = %(kind)s
                RETURNING id
                """,
                {**_fields(data), "slug": data.slug, "id": post_id, "kind": kind},
            ).fetchone()
    except UniqueViolation as error:
        raise SlugTaken(data.slug or "") from error
    conn.commit()
    return get_admin(conn, kind, row["id"]) if row else None


def delete(conn: psycopg.Connection, kind: Kind, post_id: UUID) -> bool:
    deleted = conn.execute(
        "DELETE FROM posts WHERE id = %s AND kind = %s RETURNING id", (post_id, kind)
    ).fetchone()
    conn.commit()
    return deleted is not None


def _fields(data: PostIn) -> dict[str, Any]:
    return {
        "format": data.format,
        "title": data.title,
        "title_en": data.title_en,
        "excerpt": data.excerpt,
        "excerpt_en": data.excerpt_en,
        "body": data.body,
        "body_en": data.body_en,
        "category": data.category,
        "cover_url": data.cover_url,
        "video_url": data.video_url,
        # Résolue une seule fois ici (jamais au rendu) : cf. app/services/video_meta.py.
        "video_thumbnail_url": video_meta.resolve(data.video_url) if data.video_url else None,
        "published_at": data.published_at,
    }
