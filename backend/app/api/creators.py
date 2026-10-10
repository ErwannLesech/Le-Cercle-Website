"""
Créateurs : lecture publique (`/api/creators`) et gestion réservée aux administrateurs
(`/api/admin/creators`). Le statut « En direct » arrive par le webhook Twitch
(app/api/twitch.py) ; l'administration peut aussi le basculer à la main.
"""

from uuid import UUID

from fastapi import APIRouter, HTTPException, Response, status

from app.api.deps import Conn, CreatorsUser
from app.models.creator import CreatorAdmin, CreatorIn, CreatorOut, LiveState
from app.services import audit, creators, twitch

public_router = APIRouter(prefix="/api/creators", tags=["créateurs"])
admin_router = APIRouter(prefix="/api/admin/creators", tags=["administration"])

# Champs suivis par le journal d'audit (cf. app/services/audit.py). Le suivi Twitch automatique
# (identifiants d'abonnement, badge « en direct » reçu de Twitch) n'en fait pas partie.
CREATOR_AUDIT_FIELDS = (
    "handle", "twitch_login", "avatar_url", "game", "role", "role_en", "description",
    "description_en", "socials", "sort_order", "is_visible",
)  # fmt: skip


def _not_found() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "Créateur introuvable")


def _duplicate() -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, "Cette chaîne Twitch est déjà dans le roster.")


@public_router.get("")
def list_creators(conn: Conn) -> list[CreatorOut]:
    return [CreatorOut.from_row(row) for row in creators.list_visible(conn)]


@admin_router.get("")
def admin_list(conn: Conn, _: CreatorsUser) -> list[CreatorAdmin]:
    return [CreatorAdmin.from_row(row) for row in creators.list_admin(conn)]


@admin_router.post("", status_code=status.HTTP_201_CREATED)
def admin_create(data: CreatorIn, conn: Conn, user: CreatorsUser) -> CreatorAdmin:
    try:
        row = creators.create(conn, data)
    except creators.DuplicateTwitchLogin:
        raise _duplicate() from None
    audit.record(
        conn,
        user,
        "create",
        "creator",
        entity_id=row["id"],
        entity_label=row["handle"],
        changes=audit.diff(None, row, CREATOR_AUDIT_FIELDS),
    )
    return CreatorAdmin.from_row(creators.track_if_possible(conn, row))


@admin_router.get("/{creator_id}")
def admin_read(creator_id: UUID, conn: Conn, _: CreatorsUser) -> CreatorAdmin:
    row = creators.get_admin(conn, creator_id)
    if row is None:
        raise _not_found()
    return CreatorAdmin.from_row(row)


@admin_router.put("/{creator_id}")
def admin_update(creator_id: UUID, data: CreatorIn, conn: Conn, user: CreatorsUser) -> CreatorAdmin:
    previous = creators.get_admin(conn, creator_id)
    if previous is None:
        raise _not_found()
    try:
        row = creators.update(conn, creator_id, data)
    except creators.DuplicateTwitchLogin:
        raise _duplicate() from None
    if row is None:
        raise _not_found()
    audit.record(
        conn,
        user,
        "update",
        "creator",
        entity_id=creator_id,
        entity_label=row["handle"],
        changes=audit.diff(previous, row, CREATOR_AUDIT_FIELDS),
    )
    if previous["twitch_login"] != row["twitch_login"]:
        creators.release_tracking(previous)  # l'ancienne chaîne n'est plus suivie
    return CreatorAdmin.from_row(creators.track_if_possible(conn, row))


@admin_router.delete("/{creator_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete(creator_id: UUID, conn: Conn, user: CreatorsUser) -> Response:
    row = creators.get_admin(conn, creator_id)
    if row is None:
        raise _not_found()
    creators.release_tracking(row)
    creators.delete(conn, creator_id)
    audit.record(
        conn,
        user,
        "delete",
        "creator",
        entity_id=creator_id,
        entity_label=row["handle"],
        changes=audit.diff(row, None, CREATOR_AUDIT_FIELDS),
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@admin_router.put("/{creator_id}/live")
def admin_set_live(
    creator_id: UUID, state: LiveState, conn: Conn, user: CreatorsUser
) -> CreatorAdmin:
    previous = creators.get_admin(conn, creator_id)
    row = creators.set_live(conn, creator_id, state.is_live)
    if row is None:
        raise _not_found()
    audit.record(
        conn,
        user,
        "update",
        "creator",
        entity_id=creator_id,
        entity_label=row["handle"],
        changes=audit.diff(previous, row, ("is_live",)),
    )
    return CreatorAdmin.from_row(row)


@admin_router.post("/{creator_id}/twitch-sync")
def admin_twitch_sync(creator_id: UUID, conn: Conn, _: CreatorsUser) -> CreatorAdmin:
    """Relance le suivi Twitch d'une chaîne, en remontant la cause si ça échoue."""
    row = creators.get_admin(conn, creator_id)
    if row is None:
        raise _not_found()
    if not twitch.is_configured():
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Le suivi Twitch n'est pas configuré sur ce serveur (voir docs/createurs-twitch.md).",
        )
    try:
        return CreatorAdmin.from_row(creators.sync_tracking(conn, row))
    except twitch.TwitchError as error:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, f"Twitch : {error}") from None
