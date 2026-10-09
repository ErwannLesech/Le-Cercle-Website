"""
Comptes Riot, rangs et parties : saisie (administration, bot) et formes affichées.

Règle du projet (DAT §3.3) : le site ne lit QUE la base. Ces modèles décrivent
donc des lignes déjà enregistrées par `app/services/riot_refresh.py` ; seules
les adresses d'images sont fabriquées à la lecture
(cf. `app/services/riot_assets.py`).
"""

import re
from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

from app.models.validators import clean
from app.services import riot_assets

# --- Files classées ---------------------------------------------------------
# Nom Riot → clé courte utilisée côté site. La SoloQ est la seule affichée au
# classement (DAT §4.1.4) ; la Flex est enregistrée parce qu'elle arrive dans le
# même appel, pour ne pas avoir à resynchroniser le jour où on l'affiche.
SOLO_QUEUE = "RANKED_SOLO_5x5"
FLEX_QUEUE = "RANKED_FLEX_SR"
RANKED_QUEUES: dict[str, str] = {SOLO_QUEUE: "soloq", FLEX_QUEUE: "flex"}
# Identifiants de file côté partie (match-v5, spectator-v5).
QUEUE_IDS: dict[int, str] = {420: "soloq", 440: "flex", 400: "normal", 450: "aram"}
SOLO_QUEUE_ID = 420

# Du plus bas au plus haut : sert au tri du classement (cf. services/riot_accounts.py).
TIERS: tuple[str, ...] = (
    "UNRANKED",
    "IRON",
    "BRONZE",
    "SILVER",
    "GOLD",
    "PLATINUM",
    "EMERALD",
    "DIAMOND",
    "MASTER",
    "GRANDMASTER",
    "CHALLENGER",
)
# Paliers sans division : un seul groupe, départagé aux LP.
APEX_TIERS: frozenset[str] = frozenset({"MASTER", "GRANDMASTER", "CHALLENGER"})
DIVISIONS: tuple[str, ...] = ("IV", "III", "II", "I")

# Riot ID : « Pseudo#EUW ». Riot impose 3 à 16 caractères pour le nom et 3 à 5
# pour le tag ; quelques comptes anciens ont un tag de 2 caractères.
GAME_NAME = re.compile(r"[^#\s][^#]{1,14}[^#\s]")
TAG_LINE = re.compile(r"[A-Za-z0-9]{2,5}")


def parse_riot_id(value: str) -> tuple[str, str]:
    """
    « Pseudo#EUW » → (« Pseudo », « EUW »). Lève ValueError si la forme est fausse.

    Le séparateur est le dernier « # » ; le nom lui-même n'en contient jamais
    (règle de Riot), un second « # » rend donc le Riot ID invalide.
    """
    value = " ".join(str(value).split()).strip()
    if "#" not in value:
        raise ValueError("Riot ID attendu sous la forme « Pseudo#TAG »")
    game_name, _, tag_line = value.rpartition("#")
    game_name, tag_line = game_name.strip(), tag_line.strip()
    if not GAME_NAME.fullmatch(game_name):
        raise ValueError("nom de Riot ID invalide (3 à 16 caractères)")
    if not TAG_LINE.fullmatch(tag_line):
        raise ValueError("tag de Riot ID invalide (2 à 5 lettres ou chiffres)")
    return game_name, tag_line.upper()


def riot_id(game_name: str, tag_line: str) -> str:
    return f"{game_name}#{tag_line}"


def winrate(wins: int, losses: int) -> float | None:
    """Pourcentage de victoires, arrondi au dixième. None si aucune partie."""
    games = wins + losses
    return round(100 * wins / games, 1) if games else None


# --- Saisie -----------------------------------------------------------------


class RiotAccountIn(BaseModel):
    """Compte ajouté à la main (administration) ou par le bot Discord."""

    # « Pseudo#EUW » : le PUUID, lui, est résolu auprès de Riot à l'enregistrement.
    riot_id: str = Field(max_length=32)
    # None = plateforme par défaut du serveur (RIOT_PLATFORM).
    platform: str | None = Field(default=None, max_length=8)
    # Nom affiché au classement ; à défaut, le nom du Riot ID.
    display_name: str | None = Field(default=None, max_length=64)
    # Joueur de la structure auquel rattacher ce compte (None = compte communauté).
    player_id: UUID | None = None
    # Compte principal du joueur : celui affiché sur sa fiche.
    is_main: bool = False
    # Propriétaire côté Discord (regroupe les comptes d'une même personne).
    discord_id: str | None = Field(default=None, max_length=20)
    is_visible: bool = True
    source: Literal["bot", "site", "admin"] = "admin"

    @field_validator("riot_id")
    @classmethod
    def _riot_id(cls, value: str) -> str:
        game_name, tag_line = parse_riot_id(value)
        return riot_id(game_name, tag_line)

    @field_validator("display_name", "discord_id", mode="before")
    @classmethod
    def _optional_text(cls, value: str | None) -> str | None:
        return clean(value)

    @field_validator("platform", mode="before")
    @classmethod
    def _platform(cls, value: str | None) -> str | None:
        value = clean(value)
        return value.lower() if value else None

    @property
    def game_name(self) -> str:
        return parse_riot_id(self.riot_id)[0]

    @property
    def tag_line(self) -> str:
        return parse_riot_id(self.riot_id)[1]


class RiotAccountPatch(BaseModel):
    """Modification d'un compte existant : le Riot ID, lui, vient toujours de Riot."""

    display_name: str | None = Field(default=None, max_length=64)
    player_id: UUID | None = None
    is_main: bool = False
    discord_id: str | None = Field(default=None, max_length=20)
    is_visible: bool = True
    is_verified: bool = False

    @field_validator("display_name", "discord_id", mode="before")
    @classmethod
    def _optional_text(cls, value: str | None) -> str | None:
        return clean(value)


class RiotIdIn(BaseModel):
    """
    Riot ID saisi par la personne connectée, page Compte (« lier un compte », ce que
    fait `/lier` sur Discord). Le reste (joueur, source, discord_id) est déduit du
    compte connecté par le backend, jamais saisi.
    """

    riot_id: str = Field(max_length=32)

    @field_validator("riot_id")
    @classmethod
    def _riot_id(cls, value: str) -> str:
        game_name, tag_line = parse_riot_id(value)
        return riot_id(game_name, tag_line)


# --- Affichage --------------------------------------------------------------


class ChampionPlayed(BaseModel):
    """Champion parmi les plus joués récemment (cf. `riot_accounts.recent_champions`)."""

    id: int
    name: str | None
    games: int
    icon_url: str | None

    @classmethod
    def from_entry(cls, entry: dict[str, Any]) -> "ChampionPlayed":
        name = entry.get("name") or riot_assets.champion_name(entry.get("id"))
        return cls(
            id=int(entry.get("id") or 0),
            name=name,
            games=int(entry.get("games") or 0),
            icon_url=riot_assets.champion_icon_url(name),
        )


class ChampionMastery(BaseModel):
    """Champion parmi les plus maîtrisés du compte (cf. `riot_accounts.top_champions`)."""

    id: int
    name: str | None
    points: int
    icon_url: str | None

    @classmethod
    def from_entry(cls, entry: dict[str, Any]) -> "ChampionMastery":
        name = riot_assets.champion_name(entry.get("id"))
        return cls(
            id=int(entry.get("id") or 0),
            name=name,
            points=int(entry.get("points") or 0),
            icon_url=riot_assets.champion_icon_url(name),
        )


class RankOut(BaseModel):
    """Rang sur une file classée."""

    queue: str
    # Clé courte (« soloq », « flex ») ; le nom Riot pour une file inconnue.
    queue_key: str
    tier: str
    division: str | None
    league_points: int
    wins: int
    losses: int
    games: int
    win_rate: float | None
    emblem_url: str | None
    is_hot_streak: bool
    is_inactive: bool
    updated_at: datetime | None

    @classmethod
    def from_row(cls, row: dict[str, Any]) -> "RankOut":
        wins, losses = row["wins"], row["losses"]
        return cls(
            queue=row["queue"],
            queue_key=RANKED_QUEUES.get(row["queue"], row["queue"]),
            tier=row["tier"],
            division=row["division"],
            league_points=row["league_points"],
            wins=wins,
            losses=losses,
            games=wins + losses,
            win_rate=winrate(wins, losses),
            emblem_url=riot_assets.rank_emblem_url(row["tier"]),
            is_hot_streak=row["is_hot_streak"],
            is_inactive=row["is_inactive"],
            updated_at=row["updated_at"],
        )


class LiveGame(BaseModel):
    """Partie en cours, telle que mise en cache au dernier rafraîchissement."""

    game_id: str
    queue_id: int | None
    queue_key: str | None
    champion_id: int | None
    champion_name: str | None
    champion_icon_url: str | None
    started_at: datetime | None
    checked_at: datetime | None

    @classmethod
    def from_row(cls, row: dict[str, Any]) -> "LiveGame | None":
        if not row.get("is_in_game") or not row.get("live_game_id"):
            return None
        name = riot_assets.champion_name(row.get("live_champion_id"))
        queue_id = row.get("live_queue_id")
        return cls(
            game_id=row["live_game_id"],
            queue_id=queue_id,
            queue_key=QUEUE_IDS.get(queue_id) if queue_id is not None else None,
            champion_id=row.get("live_champion_id"),
            champion_name=name,
            champion_icon_url=riot_assets.champion_icon_url(name),
            started_at=row.get("live_started_at"),
            checked_at=row.get("live_checked_at"),
        )


class AccountTeam(BaseModel):
    """Une équipe du joueur d'un compte (filtre par équipe du classement)."""

    id: UUID
    slug: str
    name: str
    color: str | None


class AccountPlayer(BaseModel):
    """Le joueur de la structure à qui appartient le compte (None = communauté)."""

    id: UUID
    handle: str
    position: str
    position_icon_url: str | None
    avatar_url: str | None
    # Certifié par le Cercle (`players.is_approved`) : la coche à côté du pseudo.
    is_approved: bool
    # Équipe principale (le badge n'en montre qu'une) ; `teams` les liste toutes, pour que
    # le filtre par équipe retrouve un joueur de plusieurs équipes.
    team_id: UUID | None
    teams: list[AccountTeam]
    team_slug: str | None
    team_name: str | None
    team_color: str | None

    @classmethod
    def from_row(cls, row: dict[str, Any]) -> "AccountPlayer | None":
        if not row.get("player_id"):
            return None
        return cls(
            id=row["player_id"],
            handle=row["player_handle"],
            position=row["player_position"],
            position_icon_url=riot_assets.position_icon_url(row["player_position"]),
            avatar_url=row["player_avatar_url"],
            is_approved=row["player_is_approved"],
            team_id=row["team_id"],
            teams=[AccountTeam(**team) for team in row.get("teams") or []],
            team_slug=row["team_slug"],
            team_name=row["team_name"],
            team_color=row["team_color"],
        )


def _public_fields(row: dict[str, Any]) -> dict[str, Any]:
    wins, losses = row["wins"], row["losses"]
    return {
        "id": row["id"],
        "riot_id": riot_id(row["game_name"], row["tag_line"]),
        "game_name": row["game_name"],
        "tag_line": row["tag_line"],
        "display_name": row["display_name"] or row["game_name"],
        "platform": row["platform"],
        "profile_icon_url": riot_assets.profile_icon_url(row["profile_icon_id"]),
        "summoner_level": row["summoner_level"],
        "tier": row["tier"],
        "division": row["division"],
        "league_points": row["league_points"],
        "wins": wins,
        "losses": losses,
        "games": wins + losses,
        "win_rate": winrate(wins, losses),
        "streak": row["streak"],
        "emblem_url": riot_assets.rank_emblem_url(row["tier"]),
        "recent_champions": [ChampionPlayed.from_entry(entry) for entry in row["recent_champions"]],
        "top_champions": [ChampionMastery.from_entry(entry) for entry in row["top_champions"]],
        "is_in_game": row["is_in_game"],
        "live": LiveGame.from_row(row),
        "player": AccountPlayer.from_row(row),
        "refreshed_at": row["refreshed_at"],
    }


class RiotAccountOut(BaseModel):
    """Ligne du classement SoloQ, telle qu'affichée sur le site public."""

    id: UUID
    riot_id: str
    game_name: str
    tag_line: str
    display_name: str
    platform: str
    profile_icon_url: str | None
    summoner_level: int | None
    # Cache de la file SoloQ (les autres files sont dans `ranks`, cf. AccountDetail).
    tier: str
    division: str | None
    league_points: int
    wins: int
    losses: int
    games: int
    win_rate: float | None
    streak: int
    emblem_url: str | None
    recent_champions: list[ChampionPlayed]
    top_champions: list[ChampionMastery]
    is_in_game: bool
    live: LiveGame | None
    player: AccountPlayer | None
    refreshed_at: datetime | None
    # Rangs par file classée (SoloQ, Flex), quand l'appelant les a chargés. Vide au
    # classement, qui n'affiche que la SoloQ déjà mise en cache sur le compte
    # (DAT §4.1.4) ; rempli sur les fiches joueurs, qui montrent les deux files.
    ranks: list[RankOut] = Field(default_factory=list)
    # 5 dernières games SoloQ (champion, KDA, victoire/défaite) : la mini-frise du
    # classement. Vide sauf quand l'appelant les a chargées (`GET /api/ladder`).
    recent_matches: list["MatchOut"] = Field(default_factory=list)

    @classmethod
    def from_row(
        cls,
        row: dict[str, Any],
        ranks: list[dict[str, Any]] | None = None,
        recent_matches: list[dict[str, Any]] | None = None,
    ) -> "RiotAccountOut":
        return cls(
            **_public_fields(row),
            ranks=[RankOut.from_row(rank) for rank in ranks or []],
            recent_matches=[MatchOut.from_row(match) for match in recent_matches or []],
        )


class MatchOut(BaseModel):
    """Une partie de l'historique, du point de vue de notre compte."""

    match_id: str
    queue_id: int
    queue_key: str | None
    started_at: datetime
    duration_seconds: int
    is_remake: bool
    champion_id: int
    champion_name: str | None
    champion_icon_url: str | None
    team_position: str | None
    kills: int
    deaths: int
    assists: int
    kda: float | None
    cs: int
    gold_earned: int
    damage_to_champions: int
    vision_score: int
    win: bool

    @classmethod
    def from_row(cls, row: dict[str, Any]) -> "MatchOut":
        deaths = row["deaths"]
        return cls(
            match_id=row["match_id"],
            queue_id=row["queue_id"],
            queue_key=QUEUE_IDS.get(row["queue_id"]),
            started_at=row["started_at"],
            duration_seconds=row["duration_seconds"],
            is_remake=row["is_remake"],
            champion_id=row["champion_id"],
            champion_name=row["champion_name"],
            champion_icon_url=riot_assets.champion_icon_url(row["champion_name"]),
            team_position=row["team_position"] or None,
            kills=row["kills"],
            deaths=deaths,
            assists=row["assists"],
            # « Perfect » (aucune mort) : pas de KDA calculable, d'où None.
            kda=round((row["kills"] + row["assists"]) / deaths, 2) if deaths else None,
            cs=row["cs"],
            gold_earned=row["gold_earned"],
            damage_to_champions=row["damage_to_champions"],
            vision_score=row["vision_score"],
            win=row["win"],
        )


# `RiotAccountOut.recent_matches` renvoie vers `MatchOut`, défini plus bas dans ce
# fichier (avant lui, on obtiendrait une partie de son propre historique) : sans
# `from __future__ import annotations` ici, l'annotation est une chaîne, que
# pydantic ne peut résoudre qu'une fois MatchOut existant - donc juste après.
RiotAccountOut.model_rebuild()


class AccountDetail(RiotAccountOut):
    """Fiche d'un compte : classement, tous ses rangs, et ses dernières parties."""

    ranks: list[RankOut]
    matches: list[MatchOut]

    @classmethod
    def build(
        cls, row: dict[str, Any], ranks: list[dict[str, Any]], matches: list[dict[str, Any]]
    ) -> "AccountDetail":
        return cls(
            **_public_fields(row),
            ranks=[RankOut.from_row(rank) for rank in ranks],
            matches=[MatchOut.from_row(match) for match in matches],
        )


class RiotAccountAdmin(RiotAccountOut):
    """Vue complète pour l'administration (comptes masqués inclus)."""

    puuid: str
    discord_id: str | None
    player_id: UUID | None
    is_main: bool
    is_visible: bool
    is_verified: bool
    source: str
    # Dernière erreur de synchronisation (Riot ID renommé, clé expirée…), effacée
    # dès qu'un rafraîchissement réussit.
    refresh_error: str | None
    identity_refreshed_at: datetime | None
    matches_refreshed_at: datetime | None
    last_match_at: datetime | None
    created_at: datetime

    @classmethod
    def from_row(cls, row: dict[str, Any]) -> "RiotAccountAdmin":
        return cls(
            **_public_fields(row),
            puuid=row["puuid"],
            discord_id=row["discord_id"],
            player_id=row["player_id"],
            is_main=row["is_main"],
            is_visible=row["is_visible"],
            is_verified=row["is_verified"],
            source=row["source"],
            refresh_error=row["refresh_error"],
            identity_refreshed_at=row["identity_refreshed_at"],
            matches_refreshed_at=row["matches_refreshed_at"],
            last_match_at=row["last_match_at"],
            created_at=row["created_at"],
        )


# --- Podium d'équipes ---------------------------------------------------------


class TeamStanding(BaseModel):
    """Une ligne du podium : LP SoloQ cumulés des comptes principaux classés de l'équipe."""

    team_id: UUID
    slug: str
    name: str
    logo_url: str | None
    color: str | None
    total_league_points: int
    ranked_player_count: int

    @classmethod
    def from_row(cls, row: dict[str, Any]) -> "TeamStanding":
        return cls(
            team_id=row["team_id"],
            slug=row["slug"],
            name=row["name"],
            logo_url=row["logo_url"],
            color=row["color"],
            total_league_points=row["total_league_points"],
            ranked_player_count=row["ranked_player_count"],
        )


# --- Partie en cours, à l'échelle du roster -----------------------------------


class LiveBan(BaseModel):
    """Un champion banni (les deux équipes)."""

    team_id: int | None
    champion_id: int | None
    champion_name: str | None
    champion_icon_url: str | None

    @classmethod
    def from_entry(cls, entry: dict[str, Any]) -> "LiveBan":
        name = entry.get("champion_name") or riot_assets.champion_name(entry.get("champion_id"))
        return cls(
            team_id=entry.get("team_id"),
            champion_id=entry.get("champion_id"),
            champion_name=name,
            champion_icon_url=riot_assets.champion_icon_url(name),
        )


class LiveParticipant(BaseModel):
    """
    Un des 10 participants d'une partie en cours.

    RGPD : aucune identité (Riot ID) pour un participant qui n'est pas un de nos
    comptes - seulement son champion, son équipe et ses sorts (`is_ours` le dit).
    Pour un des nôtres, `display_name`/`position` viennent de `riot_accounts` en
    base (jamais de Riot) : cf. `riot_accounts._attach_participant_identities`.
    """

    team_id: int | None
    champion_id: int | None
    champion_name: str | None
    champion_icon_url: str | None
    spell1_id: int | None
    spell2_id: int | None
    keystone_id: int | None
    is_ours: bool
    display_name: str | None = None
    position: str | None = None

    @classmethod
    def from_entry(cls, entry: dict[str, Any]) -> "LiveParticipant":
        name = entry.get("champion_name") or riot_assets.champion_name(entry.get("champion_id"))
        return cls(
            team_id=entry.get("team_id"),
            champion_id=entry.get("champion_id"),
            champion_name=name,
            champion_icon_url=riot_assets.champion_icon_url(name),
            spell1_id=entry.get("spell1_id"),
            spell2_id=entry.get("spell2_id"),
            keystone_id=entry.get("keystone_id"),
            is_ours=bool(entry.get("is_ours")),
            display_name=entry.get("display_name"),
            position=entry.get("player_position"),
        )


class LiveGameTile(BaseModel):
    """
    Tuile de l'onglet « En ce moment » : un de nos comptes en jeu, avec l'instantané
    de sa partie. Pas de score en direct (kills, objectifs) : Riot ne l'expose pas
    publiquement (cf. docs/joueurs-riot.md) - seulement qui joue quoi.
    """

    account_id: UUID
    riot_id: str
    display_name: str
    profile_icon_url: str | None
    tier: str
    division: str | None
    league_points: int
    player: AccountPlayer | None
    game_id: str
    queue_id: int | None
    queue_key: str | None
    started_at: datetime | None
    checked_at: datetime | None
    bans: list[LiveBan]
    participants: list[LiveParticipant]

    @classmethod
    def from_row(cls, row: dict[str, Any]) -> "LiveGameTile":
        queue_id = row.get("queue_id")
        return cls(
            account_id=row["account_id"],
            riot_id=riot_id(row["game_name"], row["tag_line"]),
            display_name=row["display_name"] or row["game_name"],
            profile_icon_url=riot_assets.profile_icon_url(row["profile_icon_id"]),
            tier=row["tier"],
            division=row["division"],
            league_points=row["league_points"],
            player=AccountPlayer.from_row(row),
            game_id=row["game_id"],
            queue_id=queue_id,
            queue_key=QUEUE_IDS.get(queue_id) if queue_id is not None else None,
            started_at=row["started_at"],
            checked_at=row["checked_at"],
            bans=[LiveBan.from_entry(entry) for entry in row["bans"]],
            participants=[LiveParticipant.from_entry(entry) for entry in row["participants"]],
        )
