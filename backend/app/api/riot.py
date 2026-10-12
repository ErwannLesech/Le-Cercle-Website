"""
Classement SoloQ : lecture publique (`/api/ladder`) et gestion des comptes Riot
réservée aux administrateurs (`/api/admin/riot`).

Aucune de ces routes n'appelle Riot pendant sa réponse, à une exception près :
l'ajout d'un compte, qui doit résoudre le Riot ID pour exister (un seul appel,
et c'est un administrateur qui attend). Tout le reste lit la base, ou dépose une
demande dans la file (`app/services/riot_queue.py`) et répond « accepté » :
avec une clé de développement, un rafraîchissement complet prend plusieurs
minutes, ce qu'aucune requête HTTP ne peut attendre.

Le bouton « Actualiser » du site est public mais encadré à trois niveaux :
plafond par adresse IP ici, dédoublonnage de la file, et délai minimum entre
deux rafraîchissements d'un même compte (`riot_refresh`).
"""

from typing import Any
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, HTTPException, Query, Request, Response, status
from pydantic import BaseModel, Field

from app.api.deps import AdminUser, Conn, PlayersUser, ensure_player_in_scope
from app.core.config import settings
from app.core.request_limit import SlidingWindowLimiter
from app.models.riot import (
    SOLO_QUEUE_ID,
    AccountDetail,
    LiveGameTile,
    RiotAccountAdmin,
    RiotAccountIn,
    RiotAccountOut,
    RiotAccountPatch,
    TeamStanding,
)
from app.services import audit, capacity, riot_accounts, riot_api, riot_queue, riot_refresh

public_router = APIRouter(prefix="/api/ladder", tags=["classement"])
admin_router = APIRouter(prefix="/api/admin/riot", tags=["administration"])

ONE_HOUR_SECONDS = 3600
_per_ip = SlidingWindowLimiter(ONE_HOUR_SECONDS)
# Mini-frise du classement : 5 dernières games SoloQ (demandé pour la page Classement).
LADDER_RECENT_MATCHES = 5


# Champs d'un compte suivis par le journal d'audit (le joueur par son pseudo).
ACCOUNT_AUDIT_FIELDS = (
    "display_name", "player_handle", "is_main", "discord_id", "is_visible", "is_verified",
)  # fmt: skip


def _account_label(row: dict[str, Any]) -> str:
    return f"{row['game_name']}#{row['tag_line']}"


class SyncRequest(BaseModel):
    """Demande de synchronisation depuis l'administration."""

    # Cf. SCOPES dans app/services/riot_refresh.py.
    scope: str = riot_refresh.DEFAULT_SCOPE
    # Comptes visés ; vide = tous les comptes visibles.
    account_ids: list[UUID] = Field(default_factory=list)
    # Ignore le délai minimum entre deux rafraîchissements d'un même compte.
    force: bool = False


def _not_found() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "Compte introuvable")


def _submit(scope: str, *, account_ids: list[UUID] | None, force: bool, label: str) -> Any:
    try:
        job = riot_queue.submit(scope, account_ids=account_ids, force=force, label=label)
    except KeyError:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            f"Périmètre inconnu : {scope} (attendu : {', '.join(riot_refresh.SCOPES)})",
        ) from None
    except riot_queue.QueueFull:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Trop de synchronisations en attente. Réessaie dans quelques minutes.",
        ) from None
    return {**job.public(), "queued": riot_queue.status()["queued"]}


# --- Classement (public) ----------------------------------------------------


@public_router.get("")
def list_ladder(conn: Conn) -> list[RiotAccountOut]:
    """
    Le classement, lu en base. Les données datent du dernier rafraîchissement.

    Les 5 dernières games SoloQ de chaque compte (mini-frise de la page Classement)
    sont chargées en une seule requête groupée, pas une par ligne.
    """
    rows = riot_accounts.list_ladder(conn)
    matches = riot_accounts.matches_for_accounts(
        conn, [row["id"] for row in rows], limit=LADDER_RECENT_MATCHES, queue_id=SOLO_QUEUE_ID
    )
    return [RiotAccountOut.from_row(row, recent_matches=matches.get(row["id"], [])) for row in rows]


@public_router.get("/sync")
def sync_status() -> dict[str, Any]:
    """Avancement des synchronisations : ce que le bouton « Actualiser » interroge."""
    return riot_queue.status()


@public_router.get("/teams")
def list_team_standings(conn: Conn) -> list[TeamStanding]:
    """Podium d'équipes : LP SoloQ cumulés des comptes principaux classés."""
    return [TeamStanding.from_row(row) for row in riot_accounts.team_standings(conn)]


@public_router.get("/live")
def list_live_games(conn: Conn) -> list[LiveGameTile]:
    """Onglet « En ce moment » : nos comptes actuellement en partie, lu en base."""
    return [LiveGameTile.from_row(row) for row in riot_accounts.live_games(conn)]


@public_router.post("/refresh-all", status_code=status.HTTP_202_ACCEPTED)
def refresh_all(request: Request) -> dict[str, Any]:
    """
    Bouton « Actualiser le classement » : dépose une synchronisation complète.

    Même garde-fou que le bouton par compte (plafond par adresse IP) ; la
    synchronisation automatique (`RIOT_SYNC_ENABLED`) couvre déjà le cas courant,
    ce bouton sert à forcer un passage immédiat.
    """
    client_ip = request.client.host if request.client else "inconnue"
    if not _per_ip.allow(client_ip, settings.riot_refresh_max_per_ip_per_hour):
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "Trop de demandes d'actualisation depuis ta connexion. Réessaie plus tard.",
            headers={"Retry-After": str(ONE_HOUR_SECONDS)},
        )
    if not riot_api.is_configured():
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "La synchronisation Riot n'est pas configurée sur ce serveur.",
        )
    return _submit(
        riot_refresh.DEFAULT_SCOPE, account_ids=None, force=False, label="bouton du site"
    )


@public_router.get("/{account_id}")
def read_account(
    account_id: UUID, conn: Conn, matches: int = Query(default=10, ge=0, le=50)
) -> AccountDetail:
    """Fiche d'un compte : rangs (SoloQ et Flex) et dernières parties enregistrées."""
    row = riot_accounts.get(conn, account_id)
    if row is None or not row["is_visible"]:
        raise _not_found()
    return AccountDetail.build(
        row,
        riot_accounts.ranks(conn, account_id),
        riot_accounts.matches(conn, account_id, limit=matches),
    )


@public_router.post("/{account_id}/refresh", status_code=status.HTTP_202_ACCEPTED)
def refresh_account(account_id: UUID, request: Request, conn: Conn) -> dict[str, Any]:
    """
    Bouton « Actualiser mon classement » : dépose une demande, ne l'attend pas.

    La réponse dit où en est la file ; le site interroge ensuite `/api/ladder/sync`.
    Un compte rafraîchi il y a moins de `RIOT_ACCOUNT_MIN_REFRESH_SECONDS` est
    ignoré par le rafraîchissement lui-même : la demande est acceptée, mais
    n'entraîne aucun appel à Riot.
    """
    row = riot_accounts.get(conn, account_id)
    if row is None or not row["is_visible"]:
        raise _not_found()
    # Adresse IP réelle seulement si uvicorn fait confiance au reverse proxy
    # (FORWARDED_ALLOW_IPS, cf. README) ; sinon tous les visiteurs partagent un plafond.
    client_ip = request.client.host if request.client else "inconnue"
    if not _per_ip.allow(client_ip, settings.riot_refresh_max_per_ip_per_hour):
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "Trop de demandes d'actualisation depuis ta connexion. Réessaie plus tard.",
            headers={"Retry-After": str(ONE_HOUR_SECONDS)},
        )
    if not riot_api.is_configured():
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "La synchronisation Riot n'est pas configurée sur ce serveur.",
        )
    return _submit(
        riot_refresh.DEFAULT_SCOPE,
        account_ids=[account_id],
        force=False,
        label="bouton du site",
    )


# --- Comptes Riot (administration) ------------------------------------------


@admin_router.get("/accounts")
def admin_list(conn: Conn, _: AdminUser) -> list[RiotAccountAdmin]:
    return [RiotAccountAdmin.from_row(row) for row in riot_accounts.list_admin(conn)]


@admin_router.post("/accounts", status_code=status.HTTP_201_CREATED)
def admin_create(
    data: RiotAccountIn, conn: Conn, user: PlayersUser, background: BackgroundTasks
) -> RiotAccountAdmin:
    """
    Ajoute un compte : le Riot ID est vérifié auprès de Riot, puis le compte est
    enregistré et un premier rafraîchissement est déposé dans la file.
    Jamais refusé par le seuil de sécurité du classement (`capacity`), mais il peut le déclencher.
    Un manager d'équipe ne peut le rattacher qu'à un joueur de son équipe.
    """
    ensure_player_in_scope(conn, user, data.player_id)
    if not riot_api.is_configured():
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Aucune clé Riot configurée sur ce serveur (RIOT_API_KEY).",
        )
    try:
        row = riot_refresh.add_account(conn, data)
    except riot_api.RiotNotFound:
        raise HTTPException(
            status.HTTP_404_NOT_FOUND, f"Riot ID introuvable : {data.riot_id}"
        ) from None
    except riot_api.RiotAuthError as error:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(error)) from None
    except riot_api.RiotError as error:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, f"Riot : {error}") from None
    except riot_accounts.DuplicateAccount:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "Ce compte Riot est déjà enregistré."
        ) from None
    _submit("full", account_ids=[row["id"]], force=True, label="nouveau compte")
    background.add_task(capacity.report, capacity.ladder_count(conn))
    audit.record(
        conn,
        user,
        "link" if row["player_id"] else "create",
        "riot_account",
        entity_id=row["id"],
        entity_label=_account_label(row),
        changes=audit.diff(None, row, ACCOUNT_AUDIT_FIELDS),
    )
    return RiotAccountAdmin.from_row(row)


@admin_router.get("/accounts/{account_id}")
def admin_read(account_id: UUID, conn: Conn, user: PlayersUser) -> RiotAccountAdmin:
    row = riot_accounts.get(conn, account_id)
    if row is None:
        raise _not_found()
    ensure_player_in_scope(conn, user, row["player_id"])
    return RiotAccountAdmin.from_row(row)


@admin_router.put("/accounts/{account_id}")
def admin_update(
    account_id: UUID, data: RiotAccountPatch, conn: Conn, user: PlayersUser
) -> RiotAccountAdmin:
    current = riot_accounts.get(conn, account_id)
    if current is None:
        raise _not_found()
    ensure_player_in_scope(conn, user, current["player_id"])
    ensure_player_in_scope(conn, user, data.player_id)
    row = riot_accounts.update(conn, account_id, data)
    if row is None:
        raise _not_found()
    changes = audit.diff(current, row, ACCOUNT_AUDIT_FIELDS)
    # Rattacher ou détacher un compte d'un joueur est l'événement à repérer : action dédiée.
    moved = "player_handle" in changes
    action = "update"
    if moved:
        action = "link" if row["player_id"] else "unlink"
    audit.record(
        conn,
        user,
        action,
        "riot_account",
        entity_id=account_id,
        entity_label=_account_label(row),
        changes=changes,
    )
    return RiotAccountAdmin.from_row(row)


@admin_router.delete("/accounts/{account_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete(account_id: UUID, conn: Conn, user: PlayersUser) -> Response:
    """Supprime le compte, ses rangs et ses parties (suppression en cascade)."""
    current = riot_accounts.get(conn, account_id)
    if current is not None:
        ensure_player_in_scope(conn, user, current["player_id"])
    if not riot_accounts.delete(conn, account_id):
        raise _not_found()
    if current is not None:
        audit.record(
            conn,
            user,
            "delete",
            "riot_account",
            entity_id=account_id,
            entity_label=_account_label(current),
            changes=audit.diff(current, None, ACCOUNT_AUDIT_FIELDS),
        )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Synchronisation (administration) ---------------------------------------


@admin_router.post("/sync", status_code=status.HTTP_202_ACCEPTED)
def admin_sync(data: SyncRequest, _: AdminUser) -> dict[str, Any]:
    """Dépose une synchronisation : tous les comptes, ou seulement ceux demandés."""
    return _submit(
        data.scope,
        account_ids=data.account_ids or None,
        force=data.force,
        label="administration",
    )


@admin_router.get("/status")
def admin_status(_: AdminUser) -> dict[str, Any]:
    """File d'attente, état du limiteur de débit et configuration Riot."""
    return riot_queue.status()
