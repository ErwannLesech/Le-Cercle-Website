"""
Équipes et joueurs de la structure : saisie en administration et formes affichées.

Un joueur est une personne, pas un compte de jeu : ses comptes Riot vivent dans
`app/models/riot.py` et lui sont rattachés (`riot_accounts.player_id`). La page
Équipes affiche donc un joueur une seule fois, même avec plusieurs comptes.

Le sens de la dépendance est à garder : ce module importe `riot`, jamais
l'inverse - un compte Riot existe sans joueur (membre de la communauté au
classement SoloQ), un joueur existe sans compte Riot (staff, coach).
"""

import re
from datetime import UTC, date, datetime
from typing import Any, Literal, get_args
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator

from app.models.post import SLUG_PATTERN
from app.models.riot import RiotAccountOut
from app.models.validators import clean, http_url, image_url
from app.services import riot_assets

# Postes et fonctions d'une fiche joueur. Point isolé : cette liste, la contrainte
# CHECK de `players.position` (app/db/schema.py) et la liste du frontend se
# modifient ensemble (un test vérifie les deux premières).
Position = Literal[
    "top",
    "jungle",
    "mid",
    "adc",
    "support",
    "fill",
    "coach",
    "manager",
    "analyst",
    "stylist",
    "community_manager",
    "other",
]
PLAYER_POSITIONS: tuple[str, ...] = get_args(Position)
# Fonctions de staff posées par l'administration : la personne ne les change pas elle-même depuis
# la page Compte (qui ne propose que les rôles de jeu), et elles ne rapportent rien au podium.
STAFF_POSITIONS: tuple[str, ...] = ("coach", "manager", "analyst", "stylist", "community_manager")

# Réseaux d'une fiche joueur, dans l'ordre d'affichage. Twitch y figure (un joueur
# peut streamer sans être un « créateur » du roster, cf. app/models/creator.py).
PlayerSocialNetwork = Literal["twitch", "youtube", "x", "instagram", "tiktok", "discord", "website"]
PLAYER_SOCIAL_NETWORKS: tuple[str, ...] = get_args(PlayerSocialNetwork)

COUNTRY_CODE = re.compile(r"[A-Za-z]{2}")
# Couleur d'équipe : hex à 6 chiffres (« #8c1f28 »), format d'un <input type="color">.
COLOR_PATTERN = re.compile(r"#[0-9A-Fa-f]{6}")

# Champions fétiches d'une fiche joueur : trois suffisent à camper un style de jeu,
# et la fiche reste lisible (le bandeau des champions récents, lui, vient de Riot).
MAX_SIGNATURE_CHAMPIONS = 3
# Jalons d'une chronologie d'équipe, enregistrés en une fois avec l'équipe.
MAX_MILESTONES = 80
# Équipes d'une même personne (un manager en suit deux ou trois, rarement plus).
MAX_PLAYER_TEAMS = 10

# Nature d'un jalon de la chronologie. Point isolé : cette liste, la contrainte CHECK
# de `team_milestones.kind` (app/db/schema.py) et la liste du frontend se modifient
# ensemble (un test vérifie les deux premières).
MilestoneKind = Literal["founding", "roster", "result", "announcement", "other"]
MILESTONE_KINDS: tuple[str, ...] = get_args(MilestoneKind)


# --- Chronologie d'une équipe ------------------------------------------------


class MilestoneIn(BaseModel):
    """
    Jalon de la chronologie d'une équipe, saisi par un administrateur.

    Un jalon « result » porte en plus une compétition et une place : il alimente
    alors le palmarès en même temps que la frise (une seule saisie).
    """

    kind: MilestoneKind = "other"
    happened_on: date
    title: str = Field(max_length=160)
    # Version anglaise facultative : le FR fait foi (repli à l'affichage).
    title_en: str | None = Field(default=None, max_length=160)
    detail: str | None = Field(default=None, max_length=500)
    detail_en: str | None = Field(default=None, max_length=500)
    competition: str | None = Field(default=None, max_length=120)
    place: int | None = Field(default=None, ge=1, le=9_999)
    # Fin d'une plage de places partagée (« 5e à 8e ») ; None = place seule.
    place_to: int | None = Field(default=None, ge=1, le=9_999)
    url: str | None = Field(default=None, max_length=500)
    # Départage deux jalons du même jour : le plus grand s'affiche en premier.
    sort_order: int = Field(default=0, ge=-10_000, le=10_000)
    is_visible: bool = True

    @field_validator("title")
    @classmethod
    def _title(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("le titre du jalon est obligatoire")
        return value

    @field_validator("title_en", "detail", "detail_en", "competition", mode="before")
    @classmethod
    def _optional_text(cls, value: str | None) -> str | None:
        return clean(value)

    @field_validator("url", mode="before")
    @classmethod
    def _optional_url(cls, value: str | None) -> str | None:
        return http_url(value)

    @model_validator(mode="after")
    def _places(self) -> "MilestoneIn":
        if self.place_to is None:
            return self
        if self.place is None:
            raise ValueError("une plage de places demande une place de départ")
        if self.place_to == self.place:  # « 5 à 5 » = la 5e place
            self.place_to = None
        elif self.place_to < self.place:
            raise ValueError("plage de places à l'envers")
        return self


class MilestoneOut(BaseModel):
    """Jalon tel qu'affiché sur la fiche d'équipe (frise et palmarès)."""

    id: UUID
    kind: str
    happened_on: date
    title: str
    title_en: str | None
    detail: str | None
    detail_en: str | None
    competition: str | None
    place: int | None
    place_to: int | None
    url: str | None

    @classmethod
    def from_row(cls, row: dict[str, Any]) -> "MilestoneOut":
        return cls(**{field: row[field] for field in cls.model_fields})


# --- Équipes ----------------------------------------------------------------


class TeamIn(BaseModel):
    """Équipe saisie par un administrateur."""

    name: str = Field(max_length=80)
    # Adresse de la fiche ; vide = fabriquée à partir du nom (cf. services/teams.py).
    slug: str | None = Field(default=None, max_length=80)
    game: str = Field(default="League of Legends", max_length=60)
    # Division, ligue ou niveau (« LFL2 », « Académie »…).
    division: str | None = Field(default=None, max_length=60)
    # Devise affichée sous le nom (facultative, comme tout le reste ici).
    tagline: str | None = Field(default=None, max_length=120)
    tagline_en: str | None = Field(default=None, max_length=120)
    logo_url: str | None = Field(default=None, max_length=500)
    banner_url: str | None = Field(default=None, max_length=500)
    description: str | None = Field(default=None, max_length=500)
    description_en: str | None = Field(default=None, max_length=500)
    # Liseré de l'équipe au classement et sur le podium ; NULL = pas encore choisie
    # (ajout au DAT, décision développeur du 2026-09-23).
    color: str | None = Field(default=None, max_length=7)
    founded_on: date | None = None
    sort_order: int = Field(default=0, ge=-10_000, le=10_000)
    is_visible: bool = True
    # Chronologie enregistrée avec l'équipe (remplacée en bloc), comme les phases
    # d'un événement : un seul formulaire, une seule requête.
    milestones: list[MilestoneIn] = Field(default_factory=list, max_length=MAX_MILESTONES)

    @field_validator("name")
    @classmethod
    def _name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("le nom est obligatoire")
        return value

    @field_validator(
        "division", "tagline", "tagline_en", "description", "description_en", mode="before"
    )
    @classmethod
    def _optional_text(cls, value: str | None) -> str | None:
        return clean(value)

    @field_validator("logo_url", "banner_url", mode="before")
    @classmethod
    def _optional_logo(cls, value: str | None) -> str | None:
        return image_url(value)

    @field_validator("color", mode="before")
    @classmethod
    def _color(cls, value: str | None) -> str | None:
        value = clean(value)
        if value is not None and not COLOR_PATTERN.fullmatch(value):
            raise ValueError("couleur attendue au format hexadécimal (#rrggbb)")
        return value

    @field_validator("slug", mode="before")
    @classmethod
    def _slug(cls, value: str | None) -> str | None:
        value = clean(value)
        if value is not None and not SLUG_PATTERN.fullmatch(value):
            raise ValueError("lettres minuscules, chiffres et tirets uniquement")
        return value


# --- Joueurs ----------------------------------------------------------------


class PlayerStoryIn(BaseModel):
    """
    Le récit d'une fiche joueur : présentation (la petite bio), phrase signature, champions
    fétiches, moment marquant, arrivée au Cercle, réseaux. TOUT est facultatif - une fiche sans rien de tout cela reste
    complète à l'affichage.

    C'est aussi ce qu'un joueur modifie lui-même depuis sa page Compte (panneau « Récit » de
    l'administration, décision développeur du 2026-09-29) : équipe, poste, visibilité et
    certification restent réservés à l'administration (`PlayerIn`). La présentation en fait
    partie depuis le 2026-10-09 : le joueur écrit sa propre bio.
    """

    description: str | None = Field(default=None, max_length=500)
    # Affichée à la place du français quand le site est en anglais (repli sur le FR si vide).
    description_en: str | None = Field(default=None, max_length=500)
    quote: str | None = Field(default=None, max_length=200)
    quote_en: str | None = Field(default=None, max_length=200)
    signature_champions: list[str] = Field(default_factory=list, max_length=MAX_SIGNATURE_CHAMPIONS)
    highlight: str | None = Field(default=None, max_length=300)
    highlight_en: str | None = Field(default=None, max_length=300)
    arrival: str | None = Field(default=None, max_length=300)
    arrival_en: str | None = Field(default=None, max_length=300)
    socials: dict[PlayerSocialNetwork, str] = Field(default_factory=dict)

    @field_validator(
        "description",
        "description_en",
        "quote",
        "quote_en",
        "highlight",
        "highlight_en",
        "arrival",
        "arrival_en",
        mode="before",
    )
    @classmethod
    def _story_text(cls, value: str | None) -> str | None:
        return clean(value)

    @field_validator("signature_champions", mode="before")
    @classmethod
    def _signature_champions(cls, value: list[str] | None) -> list[str]:
        """Libellés nettoyés, sans doublon ni case parasite (« lee sin » = « Lee Sin »)."""
        result: list[str] = []
        seen: set[str] = set()
        for entry in value or []:
            label = clean(entry)
            if label is None:
                continue
            if len(label) > 24:
                raise ValueError("nom de champion trop long (24 caractères au plus)")
            key = label.casefold()
            if key not in seen:
                seen.add(key)
                result.append(label)
        return result

    @field_validator("socials")
    @classmethod
    def _socials(cls, value: dict[str, str]) -> dict[str, str]:
        result: dict[str, str] = {}
        for network in PLAYER_SOCIAL_NETWORKS:  # ordre stable, quel que soit celui de la saisie
            try:
                link = http_url(value.get(network))
            except ValueError:
                raise ValueError(f"{network} : doit être une adresse http(s) valide") from None
            if link:
                result[network] = link
        return result


class PlayerPositionIn(BaseModel):
    """
    Le rôle de jeu que le joueur déclare lui-même (page Compte, décision développeur du
    2026-09-30) : les rôles de jeu seulement, les fonctions de staff (STAFF_POSITIONS) restent à l'administration.
    """

    position: Literal["top", "jungle", "mid", "adc", "support", "fill"]


class PlayerProfileIn(BaseModel):
    """
    Ce que le joueur règle lui-même de son identité, depuis sa page Compte (décision
    développeur du 2026-09-30) : pseudo, pays (code à 2 lettres) et date d'arrivée au Cercle.
    Équipe, poste de staff, visibilité et certification restent à l'administration.
    """

    handle: str = Field(max_length=60)
    country: str | None = Field(default=None, max_length=2)
    joined_on: date | None = None

    @field_validator("handle")
    @classmethod
    def _handle(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("le pseudo est obligatoire")
        return value

    @field_validator("country", mode="before")
    @classmethod
    def _country(cls, value: str | None) -> str | None:
        value = clean(value)
        if value is None:
            return None
        if not COUNTRY_CODE.fullmatch(value):
            raise ValueError("code pays sur 2 lettres (ex. « fr »)")
        return value.lower()

    @field_validator("joined_on")
    @classmethod
    def _joined_on(cls, value: date | None) -> date | None:
        if value is not None and value > datetime.now(UTC).date():
            raise ValueError("la date d'arrivée ne peut pas être dans le futur")
        return value


class PlayerIn(PlayerStoryIn):
    """Fiche joueur ou staff saisie par un administrateur."""

    handle: str = Field(max_length=60)
    # Équipes de la personne, la première étant la principale. Vide = sans équipe (staff,
    # joueur en pause). Plusieurs possibles : un manager de deux équipes figure dans chacune.
    team_ids: list[UUID] = Field(default_factory=list, max_length=MAX_PLAYER_TEAMS)
    position: Position = "other"
    is_substitute: bool = False
    avatar_url: str | None = Field(default=None, max_length=500)
    # Code pays ISO 3166-1 alpha-2 (« fr »), pour le drapeau.
    country: str | None = Field(default=None, max_length=2)
    # Compte Discord de la personne, s'il est connu (aucune obligation).
    discord_id: str | None = Field(default=None, max_length=20)
    joined_on: date | None = None
    sort_order: int = Field(default=0, ge=-10_000, le=10_000)
    is_visible: bool = True
    # Staff global sans équipe (head coach, manager général, recruteur…), coché à la main :
    # seuls ces joueurs sans équipe apparaissent dans la section « sans équipe » de la page
    # publique Équipes. Un joueur communauté (créé par le bot Discord du classement) reste
    # à false par défaut.
    is_global_staff: bool = False
    # Certifié par le Cercle (coche « à la Twitter » sur la fiche publique). Faux par défaut :
    # seul un administrateur le coche, jamais le joueur lui-même.
    is_approved: bool = False
    # Fiche verrouillée par la modération (abus) : à la pose, le serveur efface le récit, y
    # écrit la mention de modération et retire la certification ; la personne devient en
    # lecture seule (cf. services/teams.py `apply_lock`).
    is_locked: bool = False

    @field_validator("handle")
    @classmethod
    def _handle(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("le pseudo est obligatoire")
        return value

    @field_validator("team_ids")
    @classmethod
    def _team_ids(cls, value: list[UUID]) -> list[UUID]:
        return list(dict.fromkeys(value))  # un doublon ne compte qu'une fois, l'ordre est gardé

    @field_validator("discord_id", mode="before")
    @classmethod
    def _optional_text(cls, value: str | None) -> str | None:
        return clean(value)

    @field_validator("avatar_url", mode="before")
    @classmethod
    def _optional_avatar(cls, value: str | None) -> str | None:
        return image_url(value)

    @field_validator("country", mode="before")
    @classmethod
    def _country(cls, value: str | None) -> str | None:
        value = clean(value)
        if value is None:
            return None
        if not COUNTRY_CODE.fullmatch(value):
            raise ValueError("code pays sur 2 lettres (ex. « fr »)")
        return value.lower()


# --- Affichage --------------------------------------------------------------


class SignatureChampion(BaseModel):
    """
    Champion fétiche d'un joueur : le libellé saisi, plus sa vignette quand le nom
    correspond à un champion connu de Data Dragon. `icon_url` peut donc pointer à
    côté sur une faute de frappe : l'affichage retombe alors sur le libellé seul.
    """

    label: str
    icon_url: str | None

    @classmethod
    def from_label(cls, label: str) -> "SignatureChampion":
        return cls(
            label=label, icon_url=riot_assets.champion_icon_url(riot_assets.champion_key(label))
        )


class PlayerTeamOut(BaseModel):
    """Une équipe d'une personne (lien vers sa fiche d'équipe)."""

    id: UUID
    slug: str
    name: str


def _player_fields(row: dict[str, Any]) -> dict[str, Any]:
    player_teams = [PlayerTeamOut(**team) for team in row["teams"]]
    return {
        "id": row["id"],
        "handle": row["handle"],
        "position": row["position"],
        "is_substitute": row["is_substitute"],
        # Photo choisie par l'administration, sinon celle du Discord de la personne (si elle
        # s'est connectée au site) ; à défaut, l'affichage retombe sur l'icône du compte Riot
        # principal. Décision développeur du 2026-09-30.
        "avatar_url": row["avatar_url"] or row.get("discord_avatar_url"),
        "country": row["country"],
        "description": row["description"],
        "description_en": row["description_en"],
        "quote": row["quote"],
        "quote_en": row["quote_en"],
        "signature_champions": [
            SignatureChampion.from_label(label) for label in row["signature_champions"]
        ],
        "highlight": row["highlight"],
        "highlight_en": row["highlight_en"],
        "arrival": row["arrival"],
        "arrival_en": row["arrival_en"],
        "socials": row["socials"],
        "joined_on": row["joined_on"],
        "teams": player_teams,
        "team_name": row.get("team_name"),
        "is_approved": row["is_approved"],
    }


class PlayerOut(BaseModel):
    """Joueur tel qu'affiché sur la page Équipes."""

    id: UUID
    handle: str
    position: str
    is_substitute: bool
    avatar_url: str | None
    country: str | None
    description: str | None
    # Affichés à la place du français quand le site est en anglais (repli sur le FR
    # si vide), comme pour les créateurs et les partenaires.
    description_en: str | None
    # Récit, entièrement facultatif (cf. PlayerIn) : la fiche s'adapte à ce qui est rempli.
    quote: str | None
    quote_en: str | None
    signature_champions: list[SignatureChampion]
    highlight: str | None
    highlight_en: str | None
    arrival: str | None
    arrival_en: str | None
    socials: dict[str, str]
    joined_on: date | None
    # Toutes les équipes de la personne, la principale en premier ; vide = sans équipe.
    teams: list[PlayerTeamOut]
    # Leurs noms bout à bout (« Alpha, Bravo »), pour un sous-titre de fiche.
    team_name: str | None
    # Certifié par le Cercle : la coche de la fiche publique.
    is_approved: bool
    # Comptes Riot visibles du joueur, compte principal en premier : le premier
    # élément porte le rang à afficher sur sa fiche. Vide pour un membre du staff.
    accounts: list[RiotAccountOut]

    @classmethod
    def from_row(
        cls,
        row: dict[str, Any],
        accounts: list[dict[str, Any]],
        ranks: dict[UUID, list[dict[str, Any]]] | None = None,
    ) -> "PlayerOut":
        """`ranks` : rangs par compte (SoloQ et Flex), chargés en un lot par l'appelant."""
        by_account = ranks or {}
        return cls(
            **_player_fields(row),
            accounts=[
                RiotAccountOut.from_row(account, by_account.get(account["id"]))
                for account in accounts
            ],
        )


class PlayerAdmin(PlayerOut):
    """Vue complète pour l'administration (joueurs masqués inclus)."""

    discord_id: str | None
    sort_order: int
    is_visible: bool
    is_global_staff: bool
    is_locked: bool
    created_at: datetime
    # `avatar_url` (hérité) est la photo effective ; ce qui est saisi à la main reste
    # dans `custom_avatar_url`, pour que le formulaire n'enregistre pas l'avatar Discord.
    custom_avatar_url: str | None

    @classmethod
    def from_row(
        cls,
        row: dict[str, Any],
        accounts: list[dict[str, Any]],
        ranks: dict[UUID, list[dict[str, Any]]] | None = None,
    ) -> "PlayerAdmin":
        by_account = ranks or {}
        return cls(
            **_player_fields(row),
            custom_avatar_url=row["avatar_url"],
            accounts=[
                RiotAccountOut.from_row(account, by_account.get(account["id"]))
                for account in accounts
            ],
            discord_id=row["discord_id"],
            sort_order=row["sort_order"],
            is_visible=row["is_visible"],
            is_global_staff=row["is_global_staff"],
            is_locked=row["is_locked"],
            created_at=row["created_at"],
        )


class MyPlayerOut(PlayerOut):
    """
    La fiche vue par son propriétaire (page Compte) : en plus du public, l'état de verrouillage.
    Jamais exposé sur les routes publiques, pour ne pas afficher une sanction de modération.
    """

    is_locked: bool

    @classmethod
    def from_player(cls, player: PlayerOut, row: dict[str, Any]) -> "MyPlayerOut":
        return cls(**player.model_dump(), is_locked=row["is_locked"])


def _team_fields(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": row["id"],
        "slug": row["slug"],
        "name": row["name"],
        "game": row["game"],
        "division": row["division"],
        "tagline": row["tagline"],
        "tagline_en": row["tagline_en"],
        "logo_url": row["logo_url"],
        "banner_url": row["banner_url"],
        "description": row["description"],
        "description_en": row["description_en"],
        "color": row["color"],
        "founded_on": row["founded_on"],
    }


class TeamOut(BaseModel):
    """Équipe et son effectif, pour la page de présentation."""

    id: UUID
    slug: str
    name: str
    game: str
    division: str | None
    tagline: str | None
    tagline_en: str | None
    logo_url: str | None
    banner_url: str | None
    description: str | None
    description_en: str | None
    color: str | None
    founded_on: date | None
    players: list[PlayerOut]
    # Chronologie, du plus récent au plus ancien. Les jalons « result » servent aussi
    # de palmarès : le tri se fait à l'affichage, pas ici.
    milestones: list[MilestoneOut]

    @classmethod
    def from_row(
        cls,
        row: dict[str, Any],
        players: list[PlayerOut],
        milestones: list[dict[str, Any]] | None = None,
    ) -> "TeamOut":
        return cls(
            **_team_fields(row),
            players=players,
            milestones=[MilestoneOut.from_row(entry) for entry in milestones or []],
        )


class MilestoneAdmin(MilestoneOut):
    """Jalon vu de l'administration (jalons masqués compris)."""

    sort_order: int
    is_visible: bool

    @classmethod
    def from_row(cls, row: dict[str, Any]) -> "MilestoneAdmin":
        return cls(**{field: row[field] for field in cls.model_fields})


class TeamAdmin(BaseModel):
    """Vue d'administration d'une équipe (sans l'effectif : il a sa propre liste)."""

    id: UUID
    slug: str
    name: str
    game: str
    division: str | None
    tagline: str | None
    tagline_en: str | None
    logo_url: str | None
    banner_url: str | None
    description: str | None
    description_en: str | None
    color: str | None
    founded_on: date | None
    sort_order: int
    is_visible: bool
    player_count: int
    created_at: datetime
    # Chronologie complète (jalons masqués compris) : c'est le formulaire de l'équipe
    # qui la modifie, en bloc.
    milestones: list[MilestoneAdmin]

    @classmethod
    def from_row(
        cls, row: dict[str, Any], milestones: list[dict[str, Any]] | None = None
    ) -> "TeamAdmin":
        return cls(
            **_team_fields(row),
            sort_order=row["sort_order"],
            is_visible=row["is_visible"],
            player_count=row["player_count"],
            created_at=row["created_at"],
            milestones=[MilestoneAdmin.from_row(entry) for entry in milestones or []],
        )
