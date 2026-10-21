"""
Actualités : lecture et likes publics (`/api/posts`), gestion et modération réservées
à l'administration (`/api/admin/posts`), et espace des contributeurs certifiés
(`/api/community/posts`).
"""

from typing import Annotated, Any
from uuid import UUID

import psycopg
from fastapi import APIRouter, BackgroundTasks, HTTPException, Query, Response, status

from app.api.deps import Conn, ContributorUser, CurrentUser, PostsUser
from app.core.config import settings
from app.core.request_limit import SlidingWindowLimiter
from app.models.post import (
    CommunityPostIn,
    LikeOut,
    PostAdmin,
    PostDetail,
    PostFormat,
    PostIn,
    PostPage,
    PostSummary,
    ReviewRejectIn,
)
from app.services import audit, notifications, posts
from app.services.posts import Kind, SlugTaken, SortOrder, SourceFilter, StatusFilter

# Cette branche ne gère que les actualités ; les événements réutiliseront les
# mêmes services avec kind = "event".
NEWS: Kind = "news"

ONE_HOUR_SECONDS = 3600
_like_limiter = SlidingWindowLimiter(ONE_HOUR_SECONDS)

public_router = APIRouter(prefix="/api/posts", tags=["actualités"])
admin_router = APIRouter(prefix="/api/admin/posts", tags=["administration"])
community_router = APIRouter(prefix="/api/community/posts", tags=["actualités de la communauté"])

# Champs suivis par le journal d'audit (cf. app/services/audit.py). Une actualité de la
# communauté suit en plus son état de modération (brouillon, à confirmer, refusée).
POST_AUDIT_FIELDS = (
    "title", "title_en", "format", "excerpt", "excerpt_en", "category", "cover_url",
    "video_url", "body", "body_en", "slug", "published_at",
)  # fmt: skip
COMMUNITY_POST_AUDIT_FIELDS = (*POST_AUDIT_FIELDS, "review_status")


def _not_found() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "Publication introuvable")


def _slug_conflict() -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, "Cette adresse (slug) est déjà utilisée")


# --- Lecture publique --------------------------------------------------------


@public_router.get("")
def list_posts(
    conn: Conn,
    user: CurrentUser,
    format: Annotated[PostFormat | None, Query()] = None,
    source: Annotated[SourceFilter, Query()] = "all",
    sort: Annotated[SortOrder, Query()] = "recent",
    limit: Annotated[int, Query(ge=1, le=50)] = 12,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> PostPage:
    rows, total = posts.list_published(
        conn, NEWS, format, limit, offset, source, sort, user["id"] if user else None
    )
    return PostPage(items=[PostSummary.from_row(row) for row in rows], total=total)


@public_router.get("/{slug}")
def read_post(slug: str, conn: Conn) -> PostDetail:
    row = posts.get_published(conn, NEWS, slug)
    if row is None:
        raise _not_found()
    return PostDetail.from_row(row)


# --- Likes -------------------------------------------------------------------


def _like_out(
    conn: psycopg.Connection, post: dict[str, Any], user: dict[str, Any] | None
) -> LikeOut:
    summary = posts.get_likes(conn, post["id"], user["id"] if user else None)
    return LikeOut(
        count=summary["count"],
        liked=summary["liked"],
        # L'auteur n'aime pas sa propre actualité ; un visiteur peut (il sera invité à se connecter).
        can_like=not (user and post["author_id"] == user["id"]),
    )


def _published_or_404(conn: psycopg.Connection, slug: str) -> dict[str, Any]:
    post = posts.get_published(conn, NEWS, slug)
    if post is None:
        raise _not_found()
    return post


@public_router.get("/{slug}/like")
def read_likes(slug: str, conn: Conn, user: CurrentUser) -> LikeOut:
    return _like_out(conn, _published_or_404(conn, slug), user)


def _check_can_like(post: dict[str, Any], user: dict[str, Any] | None) -> dict[str, Any]:
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Connecte-toi pour aimer une actualité")
    if post["author_id"] == user["id"]:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Tu ne peux pas aimer ta propre actualité")
    if not _like_limiter.allow(str(user["id"]), settings.like_max_per_user_per_hour):
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "Trop de likes en peu de temps. Réessaie plus tard.",
            headers={"Retry-After": str(ONE_HOUR_SECONDS)},
        )
    return user


@public_router.put("/{slug}/like")
def like_post(slug: str, conn: Conn, user: CurrentUser) -> LikeOut:
    post = _published_or_404(conn, slug)
    account = _check_can_like(post, user)
    posts.set_like(conn, post["id"], account["id"])
    return _like_out(conn, post, account)


@public_router.delete("/{slug}/like")
def unlike_post(slug: str, conn: Conn, user: CurrentUser) -> LikeOut:
    post = _published_or_404(conn, slug)
    account = _check_can_like(post, user)
    posts.clear_like(conn, post["id"], account["id"])
    return _like_out(conn, post, account)


# --- Administration ----------------------------------------------------------


@admin_router.get("")
def admin_list(
    conn: Conn,
    _: PostsUser,
    post_status: Annotated[StatusFilter, Query(alias="status")] = "all",
) -> list[PostAdmin]:
    return [PostAdmin.from_row(row) for row in posts.list_admin(conn, NEWS, post_status)]


@admin_router.post("", status_code=status.HTTP_201_CREATED)
def admin_create(data: PostIn, conn: Conn, admin: PostsUser) -> PostAdmin:
    try:
        created = posts.create(conn, NEWS, data, admin["id"])
    except SlugTaken as error:
        raise _slug_conflict() from error
    audit.record(
        conn,
        admin,
        "create",
        "post",
        entity_id=created["id"],
        entity_label=created["title"],
        changes=audit.diff(None, created, POST_AUDIT_FIELDS),
    )
    return PostAdmin.from_row(created)


@admin_router.get("/{post_id}")
def admin_read(post_id: UUID, conn: Conn, _: PostsUser) -> PostAdmin:
    row = posts.get_admin(conn, NEWS, post_id)
    if row is None:
        raise _not_found()
    return PostAdmin.from_row(row)


@admin_router.put("/{post_id}")
def admin_update(post_id: UUID, data: PostIn, conn: Conn, admin: PostsUser) -> PostAdmin:
    before = posts.get_admin(conn, NEWS, post_id)
    try:
        row = posts.update(conn, NEWS, post_id, data)
    except SlugTaken as error:
        raise _slug_conflict() from error
    if row is None:
        raise _not_found()
    audit.record(
        conn,
        admin,
        "update",
        "post",
        entity_id=post_id,
        entity_label=row["title"],
        changes=audit.diff(before, row, POST_AUDIT_FIELDS),
    )
    return PostAdmin.from_row(row)


@admin_router.delete("/{post_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete(post_id: UUID, conn: Conn, admin: PostsUser) -> Response:
    before = posts.get_admin(conn, NEWS, post_id)
    if not posts.delete(conn, NEWS, post_id):
        raise _not_found()
    audit.record(
        conn,
        admin,
        "delete",
        "post",
        entity_id=post_id,
        entity_label=before["title"] if before else None,
        changes=audit.diff(before, None, POST_AUDIT_FIELDS),
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _no_pending_review() -> HTTPException:
    return HTTPException(
        status.HTTP_409_CONFLICT, "Cette actualité n'attend pas de confirmation (déjà traitée ?)"
    )


@admin_router.post("/{post_id}/approve")
def admin_approve(post_id: UUID, conn: Conn, admin: PostsUser) -> PostAdmin:
    """Publie une actualité de la communauté à confirmer."""
    row = posts.approve(conn, post_id, admin["id"])
    if row is None:
        raise _no_pending_review()
    audit.record(
        conn,
        admin,
        "approve",
        "post",
        entity_id=post_id,
        entity_label=row["title"],
        changes={"review_status": {"avant": "pending", "apres": "approved"}},
    )
    return PostAdmin.from_row(row)


@admin_router.post("/{post_id}/reject")
def admin_reject(post_id: UUID, data: ReviewRejectIn, conn: Conn, admin: PostsUser) -> PostAdmin:
    """Renvoie une actualité de la communauté à son auteur, avec un motif facultatif."""
    row = posts.reject(conn, post_id, admin["id"], data.note)
    if row is None:
        raise _no_pending_review()
    audit.record(
        conn,
        admin,
        "reject",
        "post",
        entity_id=post_id,
        entity_label=row["title"],
        changes={
            "review_status": {"avant": "pending", "apres": "rejected"},
            "review_note": {"avant": None, "apres": data.note},
        },
    )
    return PostAdmin.from_row(row)


# --- Contributeurs certifiés -------------------------------------------------


def _pending_cap_reached(conn: psycopg.Connection, author_id: UUID) -> HTTPException | None:
    limit = settings.community_max_pending_per_author
    if posts.count_pending(conn, author_id) >= limit:
        return HTTPException(
            status.HTTP_409_CONFLICT,
            f"Tu as déjà {limit} actualités en attente de confirmation : "
            "patiente le temps qu'elles soient examinées.",
        )
    return None


@community_router.get("")
def community_list(conn: Conn, user: ContributorUser) -> list[PostAdmin]:
    return [PostAdmin.from_row(row) for row in posts.list_owned(conn, user["id"])]


@community_router.post("", status_code=status.HTTP_201_CREATED)
def community_create(
    data: CommunityPostIn, conn: Conn, user: ContributorUser, background: BackgroundTasks
) -> PostAdmin:
    if data.submit and (blocked := _pending_cap_reached(conn, user["id"])):
        raise blocked
    row = posts.create_community(conn, data, user["id"])
    audit.record(
        conn,
        user,
        "create",
        "post",
        entity_id=row["id"],
        entity_label=row["title"],
        changes=audit.diff(None, row, COMMUNITY_POST_AUDIT_FIELDS),
        role="player",
    )
    if data.submit:
        background.add_task(notifications.notify_post_for_review, row)
    return PostAdmin.from_row(row)


@community_router.get("/{post_id}")
def community_read(post_id: UUID, conn: Conn, user: ContributorUser) -> PostAdmin:
    row = posts.get_owned(conn, post_id, user["id"])
    if row is None:
        raise _not_found()
    return PostAdmin.from_row(row)


@community_router.put("/{post_id}")
def community_update(
    post_id: UUID,
    data: CommunityPostIn,
    conn: Conn,
    user: ContributorUser,
    background: BackgroundTasks,
) -> PostAdmin:
    current = posts.get_owned(conn, post_id, user["id"])
    if current is None:
        raise _not_found()
    # Une actualité validée qu'on retouche, ou un envoi, ajoute une demande à la file.
    entering = (data.submit or current["review_status"] == "approved") and current[
        "review_status"
    ] != "pending"
    if entering and (blocked := _pending_cap_reached(conn, user["id"])):
        raise blocked
    row, became_pending = posts.update_community(conn, post_id, user["id"], data)
    if row is None:
        raise _not_found()
    audit.record(
        conn,
        user,
        "update",
        "post",
        entity_id=post_id,
        entity_label=row["title"],
        changes=audit.diff(current, row, COMMUNITY_POST_AUDIT_FIELDS),
        role="player",
    )
    if became_pending:
        background.add_task(notifications.notify_post_for_review, row)
    return PostAdmin.from_row(row)


@community_router.delete("/{post_id}", status_code=status.HTTP_204_NO_CONTENT)
def community_delete(post_id: UUID, conn: Conn, user: ContributorUser) -> Response:
    before = posts.get_owned(conn, post_id, user["id"])
    if not posts.delete_community(conn, post_id, user["id"]):
        raise _not_found()
    audit.record(
        conn,
        user,
        "delete",
        "post",
        entity_id=post_id,
        entity_label=before["title"] if before else None,
        changes=audit.diff(before, None, COMMUNITY_POST_AUDIT_FIELDS),
        role="player",
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
