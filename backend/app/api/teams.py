"""
Équipes et joueurs : lecture publique (`/api/teams`, `/api/players`) et gestion
réservée aux administrateurs (`/api/admin/teams`, `/api/admin/players`).

Chaque joueur est renvoyé avec ses comptes Riot (compte principal en tête), donc
avec son rang : la page de présentation des équipes n'a qu'un appel à faire, et
ces données viennent de la base, jamais de Riot (cf. app/api/riot.py).
"""

from typing import Any
from uuid import UUID

import psycopg
from fastapi import APIRouter, HTTPException, Response, status

from app.api.deps import AdminUser, Conn
from app.models.player import PlayerAdmin, PlayerIn, PlayerOut, TeamAdmin, TeamIn, TeamOut
from app.services import riot_accounts, teams

public_router = APIRouter(prefix="/api", tags=["équipes"])
admin_router = APIRouter(prefix="/api/admin", tags=["administration"])


def _team_not_found() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "Équipe introuvable")


def _player_not_found() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "Joueur introuvable")


def _slug_conflict() -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, "Cette adresse (slug) est déjà utilisée.")


def _players_out(
    conn: psycopg.Connection, rows: list[dict[str, Any]], *, visible_only: bool = True
) -> list[PlayerOut]:
    """Joueurs et leurs comptes Riot, en une seule requête de comptes pour tout le lot."""
    accounts = riot_accounts.list_for_players(
        conn, [row["id"] for row in rows], visible_only=visible_only
    )
    return [PlayerOut.from_row(row, accounts.get(row["id"], [])) for row in rows]


# --- Public -----------------------------------------------------------------


@public_router.get("/teams")
def list_teams(conn: Conn) -> list[TeamOut]:
    """Les équipes visibles et leur effectif."""
    rows = teams.list_teams(conn)
    players = _players_out(conn, teams.list_players(conn))
    by_team: dict[UUID, list[PlayerOut]] = {}
    for player in players:
        if player.team_id is not None:
            by_team.setdefault(player.team_id, []).append(player)
    return [TeamOut.from_row(row, by_team.get(row["id"], [])) for row in rows]


@public_router.get("/teams/{slug}")
def read_team(slug: str, conn: Conn) -> TeamOut:
    row = teams.get_team_by_slug(conn, slug)
    if row is None or not row["is_visible"]:
        raise _team_not_found()
    return TeamOut.from_row(row, _players_out(conn, teams.list_players(conn, team_id=row["id"])))


@public_router.get("/players")
def list_players(conn: Conn, without_team: bool = False) -> list[PlayerOut]:
    """Tous les joueurs visibles ; `without_team` ne garde que ceux sans équipe (staff…)."""
    return _players_out(conn, teams.list_players(conn, without_team=without_team))


# --- Équipes (administration) -----------------------------------------------


@admin_router.get("/teams")
def admin_list_teams(conn: Conn, _: AdminUser) -> list[TeamAdmin]:
    return [TeamAdmin.from_row(row) for row in teams.list_teams(conn, visible_only=False)]


@admin_router.post("/teams", status_code=status.HTTP_201_CREATED)
def admin_create_team(data: TeamIn, conn: Conn, _: AdminUser) -> TeamAdmin:
    try:
        return TeamAdmin.from_row(teams.create_team(conn, data))
    except teams.SlugTaken:
        raise _slug_conflict() from None


@admin_router.get("/teams/{team_id}")
def admin_read_team(team_id: UUID, conn: Conn, _: AdminUser) -> TeamAdmin:
    row = teams.get_team(conn, team_id)
    if row is None:
        raise _team_not_found()
    return TeamAdmin.from_row(row)


@admin_router.put("/teams/{team_id}")
def admin_update_team(team_id: UUID, data: TeamIn, conn: Conn, _: AdminUser) -> TeamAdmin:
    try:
        row = teams.update_team(conn, team_id, data)
    except teams.SlugTaken:
        raise _slug_conflict() from None
    if row is None:
        raise _team_not_found()
    return TeamAdmin.from_row(row)


@admin_router.delete("/teams/{team_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_team(team_id: UUID, conn: Conn, _: AdminUser) -> Response:
    """Supprime l'équipe ; ses joueurs sont conservés, simplement sans équipe."""
    if not teams.delete_team(conn, team_id):
        raise _team_not_found()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Joueurs (administration) -----------------------------------------------


def _player_admin(conn: psycopg.Connection, row: dict[str, Any]) -> PlayerAdmin:
    return PlayerAdmin.from_row(
        row, riot_accounts.list_for_player(conn, row["id"], visible_only=False)
    )


@admin_router.get("/players")
def admin_list_players(conn: Conn, _: AdminUser) -> list[PlayerAdmin]:
    rows = teams.list_players(conn, visible_only=False)
    accounts = riot_accounts.list_for_players(
        conn, [row["id"] for row in rows], visible_only=False
    )
    return [PlayerAdmin.from_row(row, accounts.get(row["id"], [])) for row in rows]


@admin_router.post("/players", status_code=status.HTTP_201_CREATED)
def admin_create_player(data: PlayerIn, conn: Conn, _: AdminUser) -> PlayerAdmin:
    return _player_admin(conn, teams.create_player(conn, data))


@admin_router.get("/players/{player_id}")
def admin_read_player(player_id: UUID, conn: Conn, _: AdminUser) -> PlayerAdmin:
    row = teams.get_player(conn, player_id)
    if row is None:
        raise _player_not_found()
    return _player_admin(conn, row)


@admin_router.put("/players/{player_id}")
def admin_update_player(
    player_id: UUID, data: PlayerIn, conn: Conn, _: AdminUser
) -> PlayerAdmin:
    row = teams.update_player(conn, player_id, data)
    if row is None:
        raise _player_not_found()
    return _player_admin(conn, row)


@admin_router.delete("/players/{player_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_player(player_id: UUID, conn: Conn, _: AdminUser) -> Response:
    """Supprime la fiche ; ses comptes Riot restent au classement, détachés."""
    if not teams.delete_player(conn, player_id):
        raise _player_not_found()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
