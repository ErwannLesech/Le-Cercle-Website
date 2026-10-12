"""
Équipes et joueurs : lecture publique (`/api/teams`, `/api/players`) et gestion
réservée aux administrateurs (`/api/admin/teams`, `/api/admin/players`).

Chaque joueur est renvoyé avec ses comptes Riot (compte principal en tête), donc
avec son rang : la page de présentation des équipes n'a qu'un appel à faire, et
ces données viennent de la base, jamais de Riot (cf. app/api/riot.py).
"""

import re
from typing import Any
from uuid import UUID

import psycopg
from fastapi import APIRouter, BackgroundTasks, HTTPException, Query, Response, status
from pydantic import BaseModel

from app.api.deps import (
    Conn,
    CurrentUser,
    PlayersUser,
    TeamsReader,
    TeamsUser,
    player_scope,
)
from app.core.config import settings
from app.core.permissions import has_any
from app.models.player import (
    STAFF_POSITIONS,
    MyPlayerOut,
    PlayerAdmin,
    PlayerIn,
    PlayerOut,
    PlayerPositionIn,
    PlayerProfileIn,
    PlayerStoryIn,
    TeamAdmin,
    TeamIn,
    TeamOut,
)
from app.models.riot import RiotAccountIn, RiotIdIn
from app.services import audit, capacity, riot_accounts, riot_api, riot_queue, riot_refresh, teams

public_router = APIRouter(prefix="/api", tags=["équipes"])
admin_router = APIRouter(prefix="/api/admin", tags=["administration"])


# Champs suivis par le journal d'audit (cf. app/services/audit.py). Les équipes d'un joueur sont
# journalisées par leurs NOMS (`team_name`, « Alpha, Bravo »), plus parlants que des identifiants.
TEAM_AUDIT_FIELDS = (
    "name", "slug", "game", "division", "tagline", "tagline_en", "logo_url", "banner_url",
    "description", "description_en", "color", "founded_on", "sort_order", "is_visible",
)  # fmt: skip
PLAYER_STORY_AUDIT_FIELDS = (
    "description", "description_en", "quote", "quote_en", "signature_champions", "highlight", "highlight_en", "arrival",
    "arrival_en", "socials",
)  # fmt: skip
PLAYER_PROFILE_AUDIT_FIELDS = ("handle", "country", "joined_on")
PLAYER_AUDIT_FIELDS = (
    "handle", "discord_id", "team_name", "position", "is_substitute", "avatar_url", "country",
    *PLAYER_STORY_AUDIT_FIELDS, "joined_on", "sort_order",
    "is_visible", "is_global_staff", "is_approved", "is_locked",
)  # fmt: skip


def _team_audit_view(conn: psycopg.Connection, row: dict[str, Any] | None) -> dict[str, Any] | None:
    """La fiche d'équipe telle que le journal la compare : colonnes + chronologie en lignes."""
    if row is None:
        return None
    milestones = teams.list_milestones(conn, team_id=row["id"], visible_only=False)
    return {**row, "chronologie": audit.milestone_lines(milestones)}


def _team_not_found() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "Équipe introuvable")


def _player_not_found() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "Joueur introuvable")


def _account_not_found() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "Compte introuvable")


def _locked() -> HTTPException:
    return HTTPException(
        status.HTTP_403_FORBIDDEN,
        "Ta fiche est verrouillée par la modération du Cercle : elle n'est plus modifiable.",
    )


def _discord_conflict() -> HTTPException:
    return HTTPException(
        status.HTTP_409_CONFLICT,
        "Une autre fiche porte déjà ce Discord : modifiez-la plutôt que d'en créer une seconde.",
    )


def _slug_conflict() -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, "Cette adresse (slug) est déjà utilisée.")


def _milestones_by_team(
    conn: psycopg.Connection, *, visible_only: bool = True
) -> dict[UUID, list[dict[str, Any]]]:
    """Chronologies de toutes les équipes, en une requête, regroupées par équipe."""
    grouped: dict[UUID, list[dict[str, Any]]] = {}
    for row in teams.list_milestones(conn, visible_only=visible_only):
        grouped.setdefault(row["team_id"], []).append(row)
    return grouped


def _ranks_of(
    conn: psycopg.Connection, accounts: dict[UUID, list[dict[str, Any]]]
) -> dict[UUID, list[dict[str, Any]]]:
    """Rangs (SoloQ et Flex) de tous les comptes du lot, en une requête."""
    return riot_accounts.ranks_for_accounts(
        conn, [account["id"] for rows in accounts.values() for account in rows]
    )


def _players_out(
    conn: psycopg.Connection, rows: list[dict[str, Any]], *, visible_only: bool = True
) -> list[PlayerOut]:
    """
    Joueurs, leurs comptes Riot et les rangs de ces comptes : trois requêtes pour
    tout le lot, jamais une par joueur.
    """
    accounts = riot_accounts.list_for_players(
        conn, [row["id"] for row in rows], visible_only=visible_only
    )
    ranks = _ranks_of(conn, accounts)
    return [PlayerOut.from_row(row, accounts.get(row["id"], []), ranks) for row in rows]


# --- Public -----------------------------------------------------------------


@public_router.get("/teams")
def list_teams(conn: Conn) -> list[TeamOut]:
    """Les équipes visibles, leur effectif et leur chronologie."""
    rows = teams.list_teams(conn)
    players = _players_out(conn, teams.list_players(conn))
    by_team: dict[UUID, list[PlayerOut]] = {}
    for player in players:
        for team in player.teams:  # une personne de plusieurs équipes figure dans chacune
            by_team.setdefault(team.id, []).append(player)
    milestones = _milestones_by_team(conn)
    return [
        TeamOut.from_row(row, by_team.get(row["id"], []), milestones.get(row["id"], []))
        for row in rows
    ]


@public_router.get("/teams/{slug}")
def read_team(slug: str, conn: Conn) -> TeamOut:
    row = teams.get_team_by_slug(conn, slug)
    if row is None or not row["is_visible"]:
        raise _team_not_found()
    return TeamOut.from_row(
        row,
        _players_out(conn, teams.list_players(conn, team_ids=[row["id"]])),
        teams.list_milestones(conn, team_id=row["id"]),
    )


@public_router.get("/players/me")
def read_my_player(user: CurrentUser, conn: Conn) -> MyPlayerOut | None:
    """
    Le joueur du compte connecté (retrouvé par son `discord_id`, comme le bot
    Discord du classement - cf. CLAUDE.md contrainte n°9 et `docs/discord-classement.md`),
    pour l'onglet Compte. `None` si visiteur non connecté ou si personne n'a
    encore lié de compte Riot à ce Discord (`/lier`, ou une fiche joueur
    classique). Masqué (`is_visible` false) inclus : c'est sa propre fiche.
    """
    if user is None:
        return None
    row = teams.get_player_by_discord(conn, user["discord_id"])
    if row is None:
        return None
    accounts = riot_accounts.list_for_player(conn, row["id"], visible_only=False)
    ranks = riot_accounts.ranks_for_accounts(conn, [account["id"] for account in accounts])
    return MyPlayerOut.from_player(PlayerOut.from_row(row, accounts, ranks), row)


def _require_login(user: CurrentUser) -> dict[str, Any]:
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Connexion requise")
    return user


def _my_player_out(conn: psycopg.Connection, player_id: UUID) -> MyPlayerOut:
    row = teams.get_player(conn, player_id)
    assert row is not None
    accounts = riot_accounts.list_for_player(conn, player_id, visible_only=False)
    ranks = riot_accounts.ranks_for_accounts(conn, [account["id"] for account in accounts])
    return MyPlayerOut.from_player(PlayerOut.from_row(row, accounts, ranks), row)


@public_router.put("/players/me/story")
def update_my_story(data: PlayerStoryIn, user: CurrentUser, conn: Conn) -> MyPlayerOut:
    """
    Le récit du joueur (phrase signature, champions, moment marquant, arrivée, réseaux),
    modifié par la personne connectée depuis sa page Compte : le panneau « Récit » de
    l'administration, retrouvé par `discord_id`. Rien d'autre n'est modifiable ici
    (équipe, poste, visibilité, certification : administration seulement).
    """
    me = _require_login(user)
    player = teams.get_player_by_discord(conn, me["discord_id"])
    if player is None:
        raise _player_not_found()
    if player["is_locked"]:
        raise _locked()
    updated = teams.update_player_story(conn, player["id"], data)
    audit.record(
        conn,
        me,
        "update",
        "player",
        entity_id=player["id"],
        entity_label=player["handle"],
        changes=audit.diff(player, updated, PLAYER_STORY_AUDIT_FIELDS),
        role="player",
    )
    return _my_player_out(conn, player["id"])


@public_router.put("/players/me/profile")
def update_my_profile(data: PlayerProfileIn, user: CurrentUser, conn: Conn) -> MyPlayerOut:
    """
    Pseudo, pays et date d'arrivée au Cercle, réglés par la personne connectée depuis sa page
    Compte (retrouvée par `discord_id`). Décision développeur du 2026-09-30, à valider avec le
    client : équipe, poste de staff, visibilité et certification restent à l'administration.
    """
    me = _require_login(user)
    player = teams.get_player_by_discord(conn, me["discord_id"])
    if player is None:
        raise _player_not_found()
    if player["is_locked"]:
        raise _locked()
    updated = teams.update_player_profile(conn, player["id"], data)
    audit.record(
        conn,
        me,
        "update",
        "player",
        entity_id=player["id"],
        entity_label=player["handle"],
        changes=audit.diff(player, updated, PLAYER_PROFILE_AUDIT_FIELDS),
        role="player",
    )
    return _my_player_out(conn, player["id"])


@public_router.put("/players/me/position")
def update_my_position(data: PlayerPositionIn, user: CurrentUser, conn: Conn) -> MyPlayerOut:
    """
    Le rôle de jeu (top, jungle…) déclaré par la personne connectée depuis sa page Compte :
    une fiche créée par le bot ou le site démarre à « staff » (`other`), donc sans poste.
    Une fonction de staff posée par l'administration (coach, manager, analyste, styliste, community
    manager) n'est pas modifiable
    ici. Décision développeur du 2026-09-30, à valider avec le client.
    """
    me = _require_login(user)
    player = teams.get_player_by_discord(conn, me["discord_id"])
    if player is None:
        raise _player_not_found()
    if player["is_locked"]:
        raise _locked()
    if player["position"] in STAFF_POSITIONS:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "Ton poste est géré par l'administration du Cercle"
        )
    teams.update_player_position(conn, player["id"], data.position)
    audit.record(
        conn,
        me,
        "update",
        "player",
        entity_id=player["id"],
        entity_label=player["handle"],
        changes=audit.diff(player, {"position": data.position}, ("position",)),
        role="player",
    )
    return _my_player_out(conn, player["id"])


@public_router.post("/players/me/riot-accounts", status_code=status.HTTP_201_CREATED)
def link_my_account(
    data: RiotIdIn, user: CurrentUser, conn: Conn, background: BackgroundTasks
) -> MyPlayerOut:
    """
    Lie un compte Riot au joueur de la personne connectée, depuis la page Compte -
    ce que fait `/lier` sur le Discord du classement (`docs/discord-classement.md`).
    Même garde-fou de plafond, partagé entre les deux canaux
    (`riot_accounts.count_self_service`) : voir CLAUDE.md contrainte n°9. S'y ajoute le seuil
    de sécurité du classement entier (`capacity`), qui suspend les liaisons quand il est atteint.
    """
    me = _require_login(user)
    discord_id = me["discord_id"]
    existing = teams.get_player_by_discord(conn, discord_id)
    if existing is not None and existing["is_locked"]:
        raise _locked()
    if not riot_api.is_configured():
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, "Aucune clé Riot configurée sur ce serveur."
        )
    linked = riot_accounts.count_self_service(conn, discord_id)
    if linked >= settings.discord_ladder_max_accounts_per_person:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"Tu as déjà {linked} compte(s) lié(s) (maximum "
            f"{settings.discord_ladder_max_accounts_per_person}). Retire-en un avant d'en ajouter un autre.",
        )
    if not capacity.has_room(conn):
        capacity.report(capacity.ladder_count(conn))
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, capacity.FULL_MESSAGE)
    player, _created = teams.get_or_create_player_by_discord(
        conn, discord_id, default_handle=me["display_name"]
    )
    # Compte principal seulement si le joueur n'en a encore aucun (jamais démettre
    # un compte déjà rattaché à la main, structure ou communauté).
    is_main = len(riot_accounts.list_for_player(conn, player["id"], visible_only=False)) == 0
    account_in = RiotAccountIn(
        riot_id=data.riot_id,
        discord_id=discord_id,
        player_id=player["id"],
        is_main=is_main,
        source="site",
        is_visible=True,
    )
    try:
        row = riot_refresh.add_account(conn, account_in)
    except riot_api.RiotNotFound:
        raise HTTPException(
            status.HTTP_404_NOT_FOUND, f"Riot ID introuvable : {account_in.riot_id}"
        ) from None
    except riot_api.RiotAuthError as error:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(error)) from None
    except riot_api.RiotError as error:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, f"Riot : {error}") from None
    except riot_accounts.DuplicateAccount:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "Ce compte Riot est déjà enregistré."
        ) from None
    riot_queue.submit("full", account_ids=[row["id"]], force=True, label="page Compte")
    background.add_task(capacity.report, capacity.ladder_count(conn))
    audit.record(
        conn,
        me,
        "link",
        "riot_account",
        entity_id=row["id"],
        entity_label=f"{row['game_name']}#{row['tag_line']}",
        changes={"joueur": {"avant": None, "apres": player["handle"]}},
        role="player",
    )
    return _my_player_out(conn, player["id"])


@public_router.delete(
    "/players/me/riot-accounts/{account_id}", status_code=status.HTTP_204_NO_CONTENT
)
def unlink_my_account(account_id: UUID, user: CurrentUser, conn: Conn) -> Response:
    """
    Retire un compte Riot que la personne connectée a lié elle-même (bot ou site),
    depuis la page Compte - ce que fait `/delier` sur Discord, restreint à un seul
    compte. Ne touche jamais un compte qu'un administrateur a rattaché à la main,
    même sur sa propre fiche. Supprime la fiche joueur si elle redevient vide et
    n'est rattachée à aucune équipe ni cochée staff global (même règle que `/delier`).
    """
    me = _require_login(user)
    discord_id = me["discord_id"]
    player = teams.get_player_by_discord(conn, discord_id)
    account = riot_accounts.get(conn, account_id)
    if player is not None and player["is_locked"]:
        raise _locked()
    if player is None or not riot_accounts.delete_self_service(
        conn, discord_id, account_id=account_id
    ):
        raise _account_not_found()
    audit.record(
        conn,
        me,
        "unlink",
        "riot_account",
        entity_id=account_id,
        entity_label=f"{account['game_name']}#{account['tag_line']}" if account else None,
        changes={"joueur": {"avant": player["handle"], "apres": None}},
        role="player",
    )
    remaining = riot_accounts.list_for_player(conn, player["id"], visible_only=False)
    if (
        not remaining
        and not player["teams"]
        and not player["is_global_staff"]
        and not teams.has_site_account(conn, discord_id)
    ):
        teams.delete_player(conn, player["id"])
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@public_router.get("/players")
def list_players(conn: Conn, without_team: bool = False) -> list[PlayerOut]:
    """
    Tous les joueurs visibles ; `without_team` ne garde que le STAFF GLOBAL sans équipe
    (head coach, manager général, recruteur… coché en administration). Un joueur communauté
    rattaché via le bot Discord du classement (sans équipe, non coché) n'y figure jamais :
    il reste géré en administration jusqu'à ce qu'un administrateur l'y rattache ou le coche.
    """
    return _players_out(
        conn,
        teams.list_players(
            conn,
            without_team=without_team,
            global_staff_only=without_team,
            listed_only=not without_team,
        ),
    )


class OrgPlayerOut(BaseModel):
    """Fiche joueur reliée à un Discord de l'organigramme (le Discord est celui demandé)."""

    discord_id: str
    player: PlayerOut


MAX_ORG_IDS = 20
# Un identifiant Discord (chiffres) ; la colonne est libre, donc on tolère aussi un pseudo saisi à la main.
DISCORD_ID = re.compile(r"[\w.\-]{1,20}")


@public_router.get("/players/by-discord")
def list_players_by_discord(
    conn: Conn, ids: str = Query(max_length=MAX_ORG_IDS * 21)
) -> list[OrgPlayerOut]:
    """
    Fiches visibles des Discord demandés (identifiants séparés par des virgules), pour
    l'organigramme de l'accueil : photo et fiche s'y affichent quand la personne en a une.
    Seuls les identifiants demandés sont renvoyés, jamais une liste de comptes.
    """
    wanted = [i for i in dict.fromkeys(ids.split(",")) if DISCORD_ID.fullmatch(i)]
    if not wanted:
        return []
    rows = teams.list_players_by_discord(conn, wanted[:MAX_ORG_IDS])
    players = _players_out(conn, rows)
    return [
        OrgPlayerOut(discord_id=row["discord_id"], player=player)
        for row, player in zip(rows, players, strict=True)
    ]


# --- Équipes (administration) -----------------------------------------------


def _team_admin(conn: psycopg.Connection, row: dict[str, Any]) -> TeamAdmin:
    """Équipe + sa chronologie complète (jalons masqués compris)."""
    return TeamAdmin.from_row(
        row, teams.list_milestones(conn, team_id=row["id"], visible_only=False)
    )


@admin_router.get("/teams")
def admin_list_teams(conn: Conn, user: TeamsReader) -> list[TeamAdmin]:
    """Un manager d'équipe ne voit que la sienne (liste déroulante de la fiche joueur)."""
    milestones = _milestones_by_team(conn, visible_only=False)
    rows = teams.list_teams(conn, visible_only=False)
    if not has_any(user, ("teams", "players")):
        scope = player_scope(conn, user) or []
        rows = [row for row in rows if row["id"] in scope]
    return [TeamAdmin.from_row(row, milestones.get(row["id"], [])) for row in rows]


@admin_router.post("/teams", status_code=status.HTTP_201_CREATED)
def admin_create_team(data: TeamIn, conn: Conn, user: TeamsUser) -> TeamAdmin:
    try:
        created = teams.create_team(conn, data)
    except teams.SlugTaken:
        raise _slug_conflict() from None
    audit.record(
        conn,
        user,
        "create",
        "team",
        entity_id=created["id"],
        entity_label=created["name"],
        changes=audit.diff(
            None, _team_audit_view(conn, created), (*TEAM_AUDIT_FIELDS, "chronologie")
        ),
    )
    return _team_admin(conn, created)


@admin_router.get("/teams/{team_id}")
def admin_read_team(team_id: UUID, conn: Conn, user: TeamsReader) -> TeamAdmin:
    if not has_any(user, ("teams", "players")) and team_id not in (player_scope(conn, user) or []):
        raise _team_not_found()
    row = teams.get_team(conn, team_id)
    if row is None:
        raise _team_not_found()
    return _team_admin(conn, row)


@admin_router.put("/teams/{team_id}")
def admin_update_team(team_id: UUID, data: TeamIn, conn: Conn, user: TeamsUser) -> TeamAdmin:
    """La chronologie envoyée avec l'équipe REMPLACE l'ancienne (cf. services/teams.py)."""
    before = _team_audit_view(conn, teams.get_team(conn, team_id))
    try:
        row = teams.update_team(conn, team_id, data)
    except teams.SlugTaken:
        raise _slug_conflict() from None
    if row is None:
        raise _team_not_found()
    audit.record(
        conn,
        user,
        "update",
        "team",
        entity_id=team_id,
        entity_label=row["name"],
        changes=audit.diff(
            before, _team_audit_view(conn, row), (*TEAM_AUDIT_FIELDS, "chronologie")
        ),
    )
    return _team_admin(conn, row)


@admin_router.delete("/teams/{team_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_team(team_id: UUID, conn: Conn, user: TeamsUser) -> Response:
    """Supprime l'équipe ; ses joueurs sont conservés, simplement sans équipe."""
    before = teams.get_team(conn, team_id)
    if not teams.delete_team(conn, team_id):
        raise _team_not_found()
    audit.record(
        conn,
        user,
        "delete",
        "team",
        entity_id=team_id,
        entity_label=before["name"] if before else None,
        changes=audit.diff(before, None, TEAM_AUDIT_FIELDS),
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Joueurs (administration) -----------------------------------------------


def _player_admin(conn: psycopg.Connection, row: dict[str, Any]) -> PlayerAdmin:
    accounts = riot_accounts.list_for_player(conn, row["id"], visible_only=False)
    return PlayerAdmin.from_row(
        row, accounts, riot_accounts.ranks_for_accounts(conn, [a["id"] for a in accounts])
    )


def _scoped_player(
    conn: psycopg.Connection, user: dict[str, Any], player_id: UUID
) -> dict[str, Any] | None:
    """Le joueur, ou None s'il n'existe pas OU sort des équipes gérées (404 dans les deux cas)."""
    row = teams.get_player(conn, player_id)
    scope = player_scope(conn, user)
    if (
        row is not None
        and scope is not None
        and not {t["id"] for t in row["teams"]} & {str(team_id) for team_id in scope}
    ):
        return None
    return row


def _manager_team_ids(
    scope: list[UUID], submitted: list[UUID], current: list[dict[str, Any]] | None = None
) -> list[UUID]:
    """
    Équipes d'une fiche saisie par un manager d'équipe : il ne choisit que parmi les siennes
    (`scope`), et les équipes de la fiche hors de son périmètre (`current`, au format de
    `players.teams`) restent intactes - un joueur partagé avec une autre équipe n'en est pas retiré.
    """
    chosen = [team_id for team_id in submitted if team_id in scope]
    kept = [UUID(team["id"]) for team in current or [] if UUID(team["id"]) not in scope]
    return chosen + kept


@admin_router.get("/players")
def admin_list_players(conn: Conn, user: PlayersUser) -> list[PlayerAdmin]:
    rows = teams.list_players(conn, team_ids=player_scope(conn, user), visible_only=False)
    accounts = riot_accounts.list_for_players(conn, [row["id"] for row in rows], visible_only=False)
    ranks = _ranks_of(conn, accounts)
    return [PlayerAdmin.from_row(row, accounts.get(row["id"], []), ranks) for row in rows]


@admin_router.post("/players", status_code=status.HTTP_201_CREATED)
def admin_create_player(data: PlayerIn, conn: Conn, user: PlayersUser) -> PlayerAdmin:
    if teams.discord_taken(conn, data.discord_id):
        raise _discord_conflict()
    scope = player_scope(conn, user)
    if scope is not None:  # manager d'équipe : ses équipes seulement, aucune coche réservée
        team_ids = _manager_team_ids(scope, data.team_ids)
        if not team_ids:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST, "Choisissez au moins une de vos équipes."
            )
        data = data.model_copy(
            update={
                "team_ids": team_ids,
                "is_global_staff": False,
                "is_approved": False,
                "is_locked": False,
            }
        )
    created = teams.create_player(conn, teams.apply_lock(data, was_locked=False))
    audit.record(
        conn,
        user,
        "create",
        "player",
        entity_id=created["id"],
        entity_label=created["handle"],
        changes=audit.diff(None, created, PLAYER_AUDIT_FIELDS),
    )
    return _player_admin(conn, created)


@admin_router.get("/players/{player_id}")
def admin_read_player(player_id: UUID, conn: Conn, user: PlayersUser) -> PlayerAdmin:
    row = _scoped_player(conn, user, player_id)
    if row is None:
        raise _player_not_found()
    return _player_admin(conn, row)


@admin_router.put("/players/{player_id}")
def admin_update_player(
    player_id: UUID, data: PlayerIn, conn: Conn, user: PlayersUser
) -> PlayerAdmin:
    current = _scoped_player(conn, user, player_id)
    if current is None:
        raise _player_not_found()
    if teams.discord_taken(conn, data.discord_id, except_player=player_id):
        raise _discord_conflict()
    scope = player_scope(conn, user)
    if scope is not None:  # manager d'équipe : déplace entre ses équipes, aucune coche réservée
        team_ids = _manager_team_ids(scope, data.team_ids, current["teams"])
        in_scope = [team_id for team_id in team_ids if team_id in scope]
        if not in_scope:  # il ne peut pas sortir la personne de toutes ses équipes
            team_ids = [UUID(team["id"]) for team in current["teams"]]
        data = data.model_copy(
            update={
                "team_ids": team_ids,
                "is_global_staff": current["is_global_staff"],
                "is_approved": current["is_approved"],
                "is_locked": current["is_locked"],
            }
        )
    # Verrouillage de modération : récit effacé à la pose, certification retirée.
    data = teams.apply_lock(data, was_locked=current["is_locked"])
    row = teams.update_player(conn, player_id, data)
    if row is None:
        raise _player_not_found()
    audit.record(
        conn,
        user,
        "update",
        "player",
        entity_id=player_id,
        entity_label=row["handle"],
        changes=audit.diff(current, row, PLAYER_AUDIT_FIELDS),
    )
    return _player_admin(conn, row)


@admin_router.delete("/players/{player_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_player(player_id: UUID, conn: Conn, user: PlayersUser) -> Response:
    """Supprime la fiche ET ses comptes Riot (cf. services/teams.py)."""
    before = _scoped_player(conn, user, player_id)
    if before is None or not teams.delete_player(conn, player_id):
        raise _player_not_found()
    audit.record(
        conn,
        user,
        "delete",
        "player",
        entity_id=player_id,
        entity_label=before["handle"],
        changes=audit.diff(before, None, PLAYER_AUDIT_FIELDS),
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
