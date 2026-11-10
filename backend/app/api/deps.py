"""Dépendances communes des routes : compte connecté et droits d'administration."""

from collections.abc import Callable
from typing import Annotated, Any
from uuid import UUID

import psycopg
from fastapi import Depends, HTTPException, Request, status

from app.core.config import settings
from app.core.permissions import has_any, has_coaching_access
from app.core.security import SESSION_COOKIE, read_session_token
from app.db.session import get_conn
from app.services import users

Conn = Annotated[psycopg.Connection, Depends(get_conn)]


def current_user(request: Request, conn: Conn) -> dict[str, Any] | None:
    """Compte de la session, ou None (visiteur ou session expirée).

    is_approved n'est plus vérifié ici (cf. app/api/auth.py) : aucune
    fonctionnalité du Lot 1 n'est aujourd'hui réservée aux membres approuvés.
    """
    token = request.cookies.get(SESSION_COOKIE)
    user_id = read_session_token(token) if token else None
    if user_id is None:
        return None
    try:
        user = users.get_by_id(conn, user_id)
    except psycopg.errors.InvalidTextRepresentation:  # identifiant qui n'est pas un UUID
        return None
    return user


CurrentUser = Annotated[dict[str, Any] | None, Depends(current_user)]


def require_admin(user: CurrentUser) -> dict[str, Any]:
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Connexion requise")
    if not user["is_admin"]:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Réservé aux administrateurs")
    return user


AdminUser = Annotated[dict[str, Any], Depends(require_admin)]


def require_root(user: AdminUser) -> dict[str, Any]:
    """Administrateur « racine » : son Discord figure dans ADMIN_DISCORD_IDS (nomme les autres)."""
    if not user.get("is_root"):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "Réservé aux administrateurs principaux du site"
        )
    return user


RootUser = Annotated[dict[str, Any], Depends(require_root)]


def require_permission(*needed: str) -> Callable[..., dict[str, Any]]:
    """Dépendance : compte connecté détenant AU MOINS une des permissions (admin : toutes)."""

    def dependency(user: CurrentUser) -> dict[str, Any]:
        if user is None:
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Connexion requise")
        if not has_any(user, needed):
            raise HTTPException(
                status.HTTP_403_FORBIDDEN, "Droits insuffisants pour cette rubrique"
            )
        return user

    return dependency


def require_contributor(user: CurrentUser) -> dict[str, Any]:
    """Compte connecté dont la fiche joueur est certifiée : peut écrire des actualités."""
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Connexion requise")
    if not user["can_contribute"]:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Réservé aux membres certifiés par Le Cercle : demande à l'équipe de certifier ta fiche.",
        )
    return user


ContributorUser = Annotated[dict[str, Any], Depends(require_contributor)]


def require_member(user: CurrentUser) -> dict[str, Any]:
    """Compte connecté, quel qu'il soit (réservation de coaching, « Mes séances »)."""
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Connexion requise")
    return user


MemberUser = Annotated[dict[str, Any], Depends(require_member)]


def require_coaching_visible(user: CurrentUser) -> dict[str, Any] | None:
    """
    Garde-fou d'ouverture du coaching (`COACHING_PUBLIC`) : tant qu'il est fermé, les routes
    publiques répondent 404 (et non 403 : rien ne doit laisser deviner que la page existe), sauf
    aux administrateurs du coaching et aux bêta-testeurs.
    """
    if not has_coaching_access(user, public=settings.coaching_public):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not Found")
    return user


CoachingVisitor = Annotated[dict[str, Any] | None, Depends(require_coaching_visible)]


def require_coaching_member(user: CoachingVisitor) -> dict[str, Any]:
    """Coaching visible ET compte connecté (réserver, payer, annuler)."""
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Connexion requise")
    return user


CoachingMember = Annotated[dict[str, Any], Depends(require_coaching_member)]

# Une dépendance par rubrique de l'administration. Les partenaires, la page
# Permissions et la synchronisation Riot restent sur `AdminUser`.
PostsUser = Annotated[dict[str, Any], Depends(require_permission("posts"))]
EventsUser = Annotated[dict[str, Any], Depends(require_permission("events"))]
CreatorsUser = Annotated[dict[str, Any], Depends(require_permission("creators"))]
TeamsUser = Annotated[dict[str, Any], Depends(require_permission("teams"))]
CoachingAdmin = Annotated[dict[str, Any], Depends(require_permission("coaching"))]
# Joueurs : la rubrique entière ou seulement sa propre équipe (cf. `player_scope`).
PlayersUser = Annotated[dict[str, Any], Depends(require_permission("players", "own_team_players"))]
# Lecture des équipes (liste déroulante de la fiche joueur) : toute personne qui gère
# des joueurs, en plus de celles qui gèrent les équipes.
TeamsReader = Annotated[
    dict[str, Any], Depends(require_permission("teams", "players", "own_team_players"))
]
# Envoi d'image : toute personne ayant une rubrique à alimenter.
StaffUser = Annotated[
    dict[str, Any],
    Depends(
        require_permission(
            "posts",
            "events",
            "creators",
            "partners",
            "teams",
            "players",
            "own_team_players",
            "coaching",
        )
    ),
]


def player_scope(conn: psycopg.Connection, user: dict[str, Any]) -> list[UUID] | None:
    """
    None = accès à tous les joueurs (administrateur, manager général). Sinon les
    identifiants des équipes que la personne gère : celles de la fiche joueur rattachée
    à son compte (`players.discord_id`), une ou plusieurs. Sans équipe, 403 : rien à gérer.
    """
    if has_any(user, ("players",)):
        return None
    rows = conn.execute(
        """
        SELECT pt.team_id
        FROM player_teams pt
        WHERE pt.player_id = (
            SELECT p.id FROM players p
            WHERE p.discord_id = %s
              AND EXISTS (SELECT 1 FROM player_teams x WHERE x.player_id = p.id)
            ORDER BY p.created_at LIMIT 1
        )
        ORDER BY pt.sort_order, pt.team_id
        """,
        (user["discord_id"],),
    ).fetchall()
    if not rows:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Aucune équipe n'est rattachée à votre compte : demandez à un administrateur "
            "de rattacher votre fiche joueur à votre équipe.",
        )
    return [row["team_id"] for row in rows]


def ensure_player_in_scope(
    conn: psycopg.Connection, user: dict[str, Any], player_id: UUID | None
) -> None:
    """403 si le joueur (ou l'absence de joueur) sort du périmètre des équipes gérées."""
    scope = player_scope(conn, user)
    if scope is None:
        return
    in_scope = (
        player_id is not None
        and conn.execute(
            "SELECT 1 FROM player_teams WHERE player_id = %s AND team_id = ANY(%s) LIMIT 1",
            (player_id, scope),
        ).fetchone()
    )
    if not in_scope:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Ce joueur n'est pas dans votre équipe.")
