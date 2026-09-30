"""
Actualités : lecture publique (`/api/posts`) et gestion réservée aux
administrateurs (`/api/admin/posts`).
"""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Response, status

from app.api.deps import Conn, PostsUser
from app.models.post import PostAdmin, PostDetail, PostFormat, PostIn, PostPage, PostSummary
from app.services import posts
from app.services.posts import Kind, SlugTaken, StatusFilter

# Cette branche ne gère que les actualités ; les événements réutiliseront les
# mêmes services avec kind = "event".
NEWS: Kind = "news"

public_router = APIRouter(prefix="/api/posts", tags=["actualités"])
admin_router = APIRouter(prefix="/api/admin/posts", tags=["administration"])


def _not_found() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "Publication introuvable")


def _slug_conflict() -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, "Cette adresse (slug) est déjà utilisée")


@public_router.get("")
def list_posts(
    conn: Conn,
    format: Annotated[PostFormat | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 12,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> PostPage:
    rows, total = posts.list_published(conn, NEWS, format, limit, offset)
    return PostPage(items=[PostSummary.from_row(row) for row in rows], total=total)


@public_router.get("/{slug}")
def read_post(slug: str, conn: Conn) -> PostDetail:
    row = posts.get_published(conn, NEWS, slug)
    if row is None:
        raise _not_found()
    return PostDetail.from_row(row)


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
        return PostAdmin.from_row(posts.create(conn, NEWS, data, admin["id"]))
    except SlugTaken as error:
        raise _slug_conflict() from error


@admin_router.get("/{post_id}")
def admin_read(post_id: UUID, conn: Conn, _: PostsUser) -> PostAdmin:
    row = posts.get_admin(conn, NEWS, post_id)
    if row is None:
        raise _not_found()
    return PostAdmin.from_row(row)


@admin_router.put("/{post_id}")
def admin_update(post_id: UUID, data: PostIn, conn: Conn, _: PostsUser) -> PostAdmin:
    try:
        row = posts.update(conn, NEWS, post_id, data)
    except SlugTaken as error:
        raise _slug_conflict() from error
    if row is None:
        raise _not_found()
    return PostAdmin.from_row(row)


@admin_router.delete("/{post_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete(post_id: UUID, conn: Conn, _: PostsUser) -> Response:
    if not posts.delete(conn, NEWS, post_id):
        raise _not_found()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
