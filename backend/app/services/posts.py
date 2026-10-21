"""
Publications (table `posts`) : lecture publique et gestion par l'administration.

Toutes les fonctions prennent `kind` ('news' aujourd'hui, 'event' plus tard) :
la table sert aux deux, l'espace d'administration pourra donc s'étendre aux
événements sans changer ce module.

Une actualité a une source - officielle (équipe, depuis l'administration) ou communauté
(joueur certifié, depuis le site, modérée avant publication) - et reçoit des likes. Un like est
stocké dans `post_ratings` comme un 5 sur 5 : la table des notes d'origine est conservée telle
quelle, pour pouvoir revenir aux étoiles. Cf. docs/actualites-notes-contributions.md.
"""

import re
import unicodedata
from datetime import UTC, datetime
from typing import Any, Literal
from uuid import UUID

import psycopg
from psycopg.errors import UniqueViolation

from app.models.post import CommunityPostIn, PostContent, PostIn, PostSource
from app.services import video_meta

Kind = Literal["news", "event"]
StatusFilter = Literal["all", "draft", "published", "pending", "rejected"]
SourceFilter = Literal["all", "official", "community"]
SortOrder = Literal["recent", "top"]

SLUG_MAX_LENGTH = 160
MAX_SLUG_ATTEMPTS = 50

# Un like est un 5 sur 5 (`LIKE_SCORE`). Les anciennes notes de 4 et 5 étoiles comptent aussi comme
# des likes (`LIKE_MIN_SCORE`), celles de 1 à 3 non : elles restent en base sans être affichées.
LIKE_SCORE = 5
LIKE_MIN_SCORE = 4

# Auteur affiché = pseudo du compte ; NULL si le compte a été supprimé. Likes : nombre de
# comptes ayant aimé l'actualité (0 si aucun).
SELECT_POST = f"""
    SELECT p.id, p.slug, p.title, p.title_en, p.format, p.excerpt, p.excerpt_en, p.category,
           p.cover_url, p.published_at, p.body, p.body_en, p.video_url, p.video_thumbnail_url,
           p.source, p.review_status, p.review_note, p.submitted_at, p.author_id,
           p.created_at, p.updated_at, u.display_name AS author,
           COALESCE(l.like_count, 0) AS like_count
    FROM posts p
    LEFT JOIN users u ON u.id = p.author_id
    LEFT JOIN (
        SELECT post_id, count(*) AS like_count
        FROM post_ratings WHERE score >= {LIKE_MIN_SCORE} GROUP BY post_id
    ) l ON l.post_id = p.id
"""
# Visible du public : date atteinte ET, pour la communauté, validée par la modération.
PUBLISHED = (
    "p.published_at IS NOT NULL AND p.published_at <= now() AND p.review_status = 'approved'"
)
# Un brouillon de la communauté reste privé : ni la liste ni la fiche de l'administration.
MODERATION_VISIBLE = "NOT (p.source = 'community' AND p.review_status = 'draft')"

# Tri « plus aimées » : le nombre de likes, à égalité les plus récentes d'abord.
ORDER_BY: dict[str, str] = {
    "recent": "p.published_at DESC, p.id",
    "top": "COALESCE(l.like_count, 0) DESC, p.published_at DESC, p.id",
}

ADMIN_FILTERS: dict[str, str] = {
    "all": "TRUE",
    "draft": "p.published_at IS NULL AND p.review_status = 'approved'",
    "published": "p.published_at IS NOT NULL AND p.review_status = 'approved'",
    "pending": "p.review_status = 'pending'",
    "rejected": "p.review_status = 'rejected'",
}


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
    source: SourceFilter = "all",
    sort: SortOrder = "recent",
    user_id: UUID | None = None,
) -> tuple[list[dict[str, Any]], int]:
    """Page d'actualités publiées ; `liked_by_me` vaut vrai pour celles que ce compte a aimées."""
    where = (
        f"p.kind = %(kind)s AND {PUBLISHED} AND (%(fmt)s::text IS NULL OR p.format = %(fmt)s) "
        "AND (%(source)s = 'all' OR p.source = %(source)s)"
    )
    params = {"kind": kind, "fmt": fmt, "source": source, "limit": limit, "offset": offset}
    rows = conn.execute(
        f"{SELECT_POST} WHERE {where} ORDER BY {ORDER_BY[sort]} LIMIT %(limit)s OFFSET %(offset)s",
        params,
    ).fetchall()
    liked: set[UUID] = set()
    if user_id is not None and rows:
        liked = {
            row["post_id"]
            for row in conn.execute(
                "SELECT post_id FROM post_ratings "
                "WHERE user_id = %s AND score >= %s AND post_id = ANY(%s)",
                (user_id, LIKE_MIN_SCORE, [row["id"] for row in rows]),
            ).fetchall()
        }
    for row in rows:
        row["liked_by_me"] = row["id"] in liked
    total = conn.execute(f"SELECT count(*) AS n FROM posts p WHERE {where}", params).fetchone()
    return rows, total["n"] if total else 0


def get_published(conn: psycopg.Connection, kind: Kind, slug: str) -> dict[str, Any] | None:
    return conn.execute(
        f"{SELECT_POST} WHERE p.kind = %s AND p.slug = %s AND {PUBLISHED}", (kind, slug)
    ).fetchone()


# --- Likes -------------------------------------------------------------------


def get_likes(conn: psycopg.Connection, post_id: UUID, user_id: UUID | None) -> dict[str, Any]:
    """Nombre de likes, et si ce compte a aimé (faux pour un visiteur non connecté)."""
    summary = conn.execute(
        "SELECT count(*) AS count FROM post_ratings WHERE post_id = %s AND score >= %s",
        (post_id, LIKE_MIN_SCORE),
    ).fetchone()
    liked = False
    if user_id is not None:
        liked = (
            conn.execute(
                "SELECT 1 FROM post_ratings WHERE post_id = %s AND user_id = %s AND score >= %s",
                (post_id, user_id, LIKE_MIN_SCORE),
            ).fetchone()
            is not None
        )
    assert summary is not None
    return {"count": summary["count"], "liked": liked}


def set_like(conn: psycopg.Connection, post_id: UUID, user_id: UUID) -> None:
    """Un like par compte et par actualité : aimer deux fois revient au même (5 sur 5)."""
    conn.execute(
        """
        INSERT INTO post_ratings (post_id, user_id, score) VALUES (%s, %s, %s)
        ON CONFLICT (post_id, user_id) DO UPDATE SET score = EXCLUDED.score, updated_at = now()
        """,
        (post_id, user_id, LIKE_SCORE),
    )
    conn.commit()


def clear_like(conn: psycopg.Connection, post_id: UUID, user_id: UUID) -> None:
    conn.execute("DELETE FROM post_ratings WHERE post_id = %s AND user_id = %s", (post_id, user_id))
    conn.commit()


# --- Administration ----------------------------------------------------------


def list_admin(conn: psycopg.Connection, kind: Kind, status: StatusFilter) -> list[dict[str, Any]]:
    """Les actualités à confirmer d'abord, puis les plus récemment modifiées."""
    return conn.execute(
        f"{SELECT_POST} WHERE p.kind = %s AND {MODERATION_VISIBLE} AND {ADMIN_FILTERS[status]} "
        "ORDER BY (p.review_status = 'pending') DESC, p.updated_at DESC",
        (kind,),
    ).fetchall()


def get_admin(conn: psycopg.Connection, kind: Kind, post_id: UUID) -> dict[str, Any] | None:
    return conn.execute(
        f"{SELECT_POST} WHERE p.kind = %s AND p.id = %s AND {MODERATION_VISIBLE}", (kind, post_id)
    ).fetchone()


def create(conn: psycopg.Connection, kind: Kind, data: PostIn, author_id: UUID) -> dict[str, Any]:
    """
    Crée un post officiel. Sans slug demandé, il vient du titre et reçoit un suffixe
    numérique si l'adresse existe déjà ; avec un slug explicite déjà pris,
    lève `SlugTaken`.
    """
    return _insert(conn, kind, data, author_id, slug=data.slug, published_at=data.published_at)


def update(
    conn: psycopg.Connection, kind: Kind, post_id: UUID, data: PostIn
) -> dict[str, Any] | None:
    """
    Modifie un post ; le slug ne change que s'il est explicitement fourni. La source et l'état
    de modération ne changent jamais ici : seule la modération (`approve`, `reject`) les pilote.

    Nouvelle date de publication (à la minute près, l'éditeur n'envoie pas les secondes) : l'annonce
    Discord est de nouveau due, 3 minutes après cette date si l'actualité est toujours publiée.
    Un simple retour en brouillon (date vide) ne change rien, mais republier ensuite fixe une
    nouvelle date et relance donc l'annonce.
    """
    try:
        with conn.transaction():
            row = conn.execute(
                """
                UPDATE posts
                SET format = %(format)s, title = %(title)s, title_en = %(title_en)s,
                    excerpt = %(excerpt)s, excerpt_en = %(excerpt_en)s, body = %(body)s,
                    body_en = %(body_en)s, category = %(category)s, cover_url = %(cover_url)s,
                    video_url = %(video_url)s, video_thumbnail_url = %(video_thumbnail_url)s,
                    announced_at = CASE
                        WHEN %(published_at)s::timestamptz IS NOT NULL
                         AND date_trunc('minute', published_at) IS DISTINCT FROM
                             date_trunc('minute', %(published_at)s::timestamptz)
                        THEN NULL ELSE announced_at END,
                    published_at = %(published_at)s, slug = COALESCE(%(slug)s, slug),
                    updated_at = now()
                WHERE id = %(id)s AND kind = %(kind)s AND (
                    source = 'official' OR review_status <> 'draft'
                )
                RETURNING id
                """,
                {
                    **_fields(data),
                    "published_at": data.published_at,
                    "slug": data.slug,
                    "id": post_id,
                    "kind": kind,
                },
            ).fetchone()
    except UniqueViolation as error:
        raise SlugTaken(data.slug or "") from error
    conn.commit()
    return get_admin(conn, kind, row["id"]) if row else None


def delete(conn: psycopg.Connection, kind: Kind, post_id: UUID) -> bool:
    deleted = conn.execute(
        "DELETE FROM posts WHERE id = %s AND kind = %s "
        "AND (source = 'official' OR review_status <> 'draft') RETURNING id",
        (post_id, kind),
    ).fetchone()
    conn.commit()
    return deleted is not None


# --- Modération des actualités de la communauté -----------------------------------


def approve(conn: psycopg.Connection, post_id: UUID, reviewer_id: UUID) -> dict[str, Any] | None:
    """
    Valide une actualité à confirmer : elle est publiée tout de suite (ou conserve sa date si
    elle l'avait déjà été avant une modification de son auteur). None si elle n'attend rien.
    """
    row = conn.execute(
        """
        UPDATE posts
        SET review_status = 'approved', review_note = NULL, reviewed_at = now(),
            reviewed_by = %s, published_at = COALESCE(published_at, now()), updated_at = now()
        WHERE id = %s AND kind = 'news' AND source = 'community' AND review_status = 'pending'
        RETURNING id
        """,
        (reviewer_id, post_id),
    ).fetchone()
    conn.commit()
    return get_admin(conn, "news", row["id"]) if row else None


def reject(
    conn: psycopg.Connection, post_id: UUID, reviewer_id: UUID, note: str | None
) -> dict[str, Any] | None:
    """Renvoie une actualité à son auteur, avec un motif facultatif. None si elle n'attend rien."""
    row = conn.execute(
        """
        UPDATE posts
        SET review_status = 'rejected', review_note = %s, reviewed_at = now(),
            reviewed_by = %s, updated_at = now()
        WHERE id = %s AND kind = 'news' AND source = 'community' AND review_status = 'pending'
        RETURNING id
        """,
        (note, reviewer_id, post_id),
    ).fetchone()
    conn.commit()
    return get_admin(conn, "news", row["id"]) if row else None


# --- Actualités de la communauté (côté contributeur) -------------------------------


def list_owned(conn: psycopg.Connection, author_id: UUID) -> list[dict[str, Any]]:
    return conn.execute(
        f"{SELECT_POST} WHERE p.kind = 'news' AND p.source = 'community' AND p.author_id = %s "
        "ORDER BY p.updated_at DESC",
        (author_id,),
    ).fetchall()


def get_owned(conn: psycopg.Connection, post_id: UUID, author_id: UUID) -> dict[str, Any] | None:
    return conn.execute(
        f"{SELECT_POST} WHERE p.kind = 'news' AND p.source = 'community' "
        "AND p.id = %s AND p.author_id = %s",
        (post_id, author_id),
    ).fetchone()


def count_pending(conn: psycopg.Connection, author_id: UUID) -> int:
    row = conn.execute(
        "SELECT count(*) AS n FROM posts WHERE source = 'community' AND author_id = %s "
        "AND review_status = 'pending'",
        (author_id,),
    ).fetchone()
    return row["n"] if row else 0


def create_community(
    conn: psycopg.Connection, data: CommunityPostIn, author_id: UUID
) -> dict[str, Any]:
    """Crée l'actualité d'un contributeur : brouillon privé, ou tout de suite à confirmer."""
    return _insert(
        conn,
        "news",
        data,
        author_id,
        slug=None,
        source="community",
        review_status="pending" if data.submit else "draft",
    )


def next_status(current: str, submit: bool) -> str:
    """
    État après un enregistrement par l'auteur. Une actualité déjà validée repasse toujours
    à confirmer (modifier le texte publié ne contourne pas la modération) ; une actualité
    refusée garde son refus tant qu'elle n'est pas renvoyée ; une actualité à confirmer
    peut être retirée en brouillon.
    """
    if current == "approved":
        return "pending"
    if submit:
        return "pending"
    return "rejected" if current == "rejected" else "draft"


def update_community(
    conn: psycopg.Connection, post_id: UUID, author_id: UUID, data: CommunityPostIn
) -> tuple[dict[str, Any] | None, bool]:
    """
    Modifie l'actualité d'un contributeur. Renvoie la ligne et si elle vient d'entrer dans
    la file « à confirmer » (c'est alors qu'il faut prévenir l'équipe, pas à chaque retouche).
    """
    current = get_owned(conn, post_id, author_id)
    if current is None:
        return None, False
    status = next_status(current["review_status"], data.submit)
    entering = status == "pending" and current["review_status"] != "pending"
    row = conn.execute(
        """
        UPDATE posts
        SET format = %(format)s, title = %(title)s, title_en = %(title_en)s,
            excerpt = %(excerpt)s, excerpt_en = %(excerpt_en)s, body = %(body)s,
            body_en = %(body_en)s, category = %(category)s, cover_url = %(cover_url)s,
            video_url = %(video_url)s, video_thumbnail_url = %(video_thumbnail_url)s,
            review_status = %(status)s,
            review_note = CASE WHEN %(keep_note)s THEN review_note END,
            submitted_at = CASE WHEN %(entering)s THEN now() ELSE submitted_at END,
            updated_at = now()
        WHERE id = %(id)s AND author_id = %(author_id)s AND source = 'community'
        RETURNING id
        """,
        {
            **_fields(data),
            "status": status,
            "keep_note": status == "rejected",  # le motif d'un refus reste lisible jusqu'au renvoi
            "entering": entering,
            "id": post_id,
            "author_id": author_id,
        },
    ).fetchone()
    conn.commit()
    return (get_owned(conn, post_id, author_id) if row else None), entering


def delete_community(conn: psycopg.Connection, post_id: UUID, author_id: UUID) -> bool:
    deleted = conn.execute(
        "DELETE FROM posts WHERE id = %s AND author_id = %s AND source = 'community' RETURNING id",
        (post_id, author_id),
    ).fetchone()
    conn.commit()
    return deleted is not None


# --- Interne -----------------------------------------------------------------


def _insert(
    conn: psycopg.Connection,
    kind: Kind,
    data: PostContent,
    author_id: UUID,
    *,
    slug: str | None,
    published_at: Any = None,
    source: PostSource = "official",
    review_status: str = "approved",
) -> dict[str, Any]:
    base = slug or slugify(data.title)
    attempts = 1 if slug else MAX_SLUG_ATTEMPTS
    for attempt in range(1, attempts + 1):
        try:
            with conn.transaction():  # point de sauvegarde : l'échec n'annule pas le reste
                row = conn.execute(
                    """
                    INSERT INTO posts (kind, format, slug, title, title_en, excerpt, excerpt_en,
                                       body, body_en, category, cover_url, video_url,
                                       video_thumbnail_url, published_at, author_id, source,
                                       review_status, submitted_at)
                    VALUES (%(kind)s, %(format)s, %(slug)s, %(title)s, %(title_en)s, %(excerpt)s,
                            %(excerpt_en)s, %(body)s, %(body_en)s, %(category)s, %(cover_url)s,
                            %(video_url)s, %(video_thumbnail_url)s, %(published_at)s,
                            %(author_id)s, %(source)s, %(review_status)s, %(submitted_at)s)
                    RETURNING id
                    """,
                    {
                        **_fields(data),
                        "published_at": published_at,
                        "kind": kind,
                        "slug": candidate_slug(base, attempt),
                        "author_id": author_id,
                        "source": source,
                        "review_status": review_status,
                        "submitted_at": datetime.now(UTC) if review_status == "pending" else None,
                    },
                ).fetchone()
        except UniqueViolation:
            continue
        conn.commit()
        assert row is not None
        created = conn.execute(f"{SELECT_POST} WHERE p.id = %s", (row["id"],)).fetchone()
        assert created is not None
        return created
    raise SlugTaken(base)


def _fields(data: PostContent) -> dict[str, Any]:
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
    }
