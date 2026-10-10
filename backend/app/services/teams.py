"""
Équipes et joueurs de la structure (tables `teams` et `players`).

Lecture publique pour la page de présentation des équipes, gestion par
l'administration. Les comptes Riot rattachés (et donc les rangs) viennent de
`riot_accounts.py` : ce module ne connaît pas Riot, il ne fait que des
personnes et des effectifs.

Ordre d'affichage d'un effectif : `sort_order` (l'administration a le dernier
mot), puis titulaires avant remplaçants, puis l'ordre des postes du jeu (top,
jungle, mid, adc, support, puis le staff), puis le pseudo.
"""

from collections.abc import Sequence
from typing import Any
from uuid import UUID

import psycopg
from psycopg.errors import UniqueViolation
from psycopg.types.json import Jsonb

from app.models.player import (
    PLAYER_POSITIONS,
    MilestoneIn,
    PlayerIn,
    PlayerProfileIn,
    PlayerStoryIn,
    TeamIn,
)
from app.services.posts import candidate_slug, slugify

MAX_SLUG_ATTEMPTS = 20

SELECT_TEAM = """
    SELECT t.id, t.slug, t.name, t.game, t.division, t.tagline, t.tagline_en, t.logo_url,
           t.banner_url, t.description, t.description_en, t.color, t.founded_on, t.sort_order,
           t.is_visible, t.created_at,
           (SELECT count(*) FROM player_teams pt WHERE pt.team_id = t.id) AS player_count
    FROM teams t
"""
TEAM_ORDER = "ORDER BY t.sort_order, lower(t.name), t.id"

# Équipe principale d'un joueur `p` (la première de sa liste) : pour les affichages qui n'en
# montrent qu'une seule (classement, parties en cours). À insérer dans un `JOIN teams t ON t.id = …`.
PRIMARY_TEAM_ID = (
    "(SELECT pt.team_id FROM player_teams pt WHERE pt.player_id = p.id "
    "ORDER BY pt.sort_order, pt.team_id LIMIT 1)"
)

# `teams` : les équipes de la personne, dans l'ordre saisi (la première est la principale) ;
# `team_name` : leurs noms bout à bout (« Alpha, Bravo »), pour l'affichage et le journal d'audit.
SELECT_PLAYER = """
    SELECT p.id, p.discord_id, p.handle, p.position, p.is_substitute, p.avatar_url,
           p.country, p.description, p.description_en, p.quote, p.quote_en,
           p.signature_champions, p.highlight, p.highlight_en, p.arrival, p.arrival_en,
           p.socials, p.joined_on, p.sort_order, p.is_visible, p.is_global_staff, p.is_approved, p.is_locked, p.created_at,
           (SELECT coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'slug', t.slug, 'name', t.name)
                                      ORDER BY pt.sort_order, pt.team_id), '[]'::jsonb)
              FROM player_teams pt JOIN teams t ON t.id = pt.team_id
             WHERE pt.player_id = p.id) AS teams,
           (SELECT string_agg(t.name, ', ' ORDER BY pt.sort_order, pt.team_id)
              FROM player_teams pt JOIN teams t ON t.id = pt.team_id
             WHERE pt.player_id = p.id) AS team_name,
           u.avatar_url AS discord_avatar_url
    FROM players p
    LEFT JOIN users u ON u.discord_id = p.discord_id
"""
PLAYER_ORDER = """
    ORDER BY p.sort_order, p.is_substitute,
             array_position(%(positions)s::text[], p.position), lower(p.handle), p.id
"""
PLAYER_ORDER_PARAMS: dict[str, Any] = {"positions": list(PLAYER_POSITIONS)}


class SlugTaken(Exception):
    """L'adresse (slug) demandée explicitement est déjà utilisée par une autre équipe."""


# --- Équipes ----------------------------------------------------------------


def list_teams(conn: psycopg.Connection, *, visible_only: bool = True) -> list[dict[str, Any]]:
    where = "WHERE t.is_visible" if visible_only else ""
    return conn.execute(f"{SELECT_TEAM} {where} {TEAM_ORDER}").fetchall()


def get_team(conn: psycopg.Connection, team_id: UUID) -> dict[str, Any] | None:
    return conn.execute(f"{SELECT_TEAM} WHERE t.id = %s", (team_id,)).fetchone()


def get_team_by_slug(conn: psycopg.Connection, slug: str) -> dict[str, Any] | None:
    return conn.execute(f"{SELECT_TEAM} WHERE t.slug = %s", (slug,)).fetchone()


def _team_fields(data: TeamIn) -> dict[str, Any]:
    """Colonnes de la table : la chronologie a sa propre table, le slug son propre calcul."""
    return data.model_dump(exclude={"slug", "milestones"})


def create_team(conn: psycopg.Connection, data: TeamIn) -> dict[str, Any]:
    """Sans slug demandé, il vient du nom et reçoit un suffixe numérique s'il est déjà pris."""
    base = data.slug or slugify(data.name)
    attempts = 1 if data.slug else MAX_SLUG_ATTEMPTS
    for attempt in range(1, attempts + 1):
        try:
            with conn.transaction():  # point de sauvegarde : l'échec n'annule pas le reste
                row = conn.execute(
                    """
                    INSERT INTO teams (slug, name, game, division, tagline, tagline_en,
                                       logo_url, banner_url, description, description_en, color,
                                       founded_on, sort_order, is_visible)
                    VALUES (%(slug)s, %(name)s, %(game)s, %(division)s, %(tagline)s,
                            %(tagline_en)s, %(logo_url)s, %(banner_url)s, %(description)s,
                            %(description_en)s, %(color)s, %(founded_on)s, %(sort_order)s,
                            %(is_visible)s)
                    RETURNING id
                    """,
                    {**_team_fields(data), "slug": candidate_slug(base, attempt)},
                ).fetchone()
        except UniqueViolation:
            continue
        assert row is not None
        replace_milestones(conn, row["id"], data.milestones)
        conn.commit()
        created = get_team(conn, row["id"])
        assert created is not None
        return created
    raise SlugTaken


def update_team(conn: psycopg.Connection, team_id: UUID, data: TeamIn) -> dict[str, Any] | None:
    """Un slug laissé vide conserve l'adresse actuelle : les liens déjà partagés survivent."""
    try:
        row = conn.execute(
            """
            UPDATE teams
            SET slug = coalesce(%(slug)s, slug), name = %(name)s, game = %(game)s,
                division = %(division)s, tagline = %(tagline)s, tagline_en = %(tagline_en)s,
                logo_url = %(logo_url)s, banner_url = %(banner_url)s,
                description = %(description)s, description_en = %(description_en)s,
                color = %(color)s, founded_on = %(founded_on)s, sort_order = %(sort_order)s,
                is_visible = %(is_visible)s
            WHERE id = %(id)s
            RETURNING id
            """,
            {**_team_fields(data), "slug": data.slug, "id": team_id},
        ).fetchone()
    except UniqueViolation:
        conn.rollback()
        raise SlugTaken from None
    if row is not None:
        replace_milestones(conn, row["id"], data.milestones)
    conn.commit()
    return get_team(conn, row["id"]) if row else None


def delete_team(conn: psycopg.Connection, team_id: UUID) -> bool:
    """Les joueurs de l'équipe ne sont pas supprimés : ils la quittent (sans équipe s'ils n'en ont pas d'autre)."""
    deleted = conn.execute("DELETE FROM teams WHERE id = %s RETURNING id", (team_id,)).fetchone()
    conn.commit()
    return deleted is not None


# --- Chronologie ------------------------------------------------------------

SELECT_MILESTONE = """
    SELECT id, team_id, kind, happened_on, title, title_en, detail, detail_en, competition,
           place, place_to, url, sort_order, is_visible
    FROM team_milestones
"""
# Du plus récent au plus ancien : la frise se lit de haut en bas, l'étape la plus
# récente en tête (cf. components/teams/TeamTimeline.tsx).
MILESTONE_ORDER = "ORDER BY happened_on DESC, sort_order DESC, created_at DESC"


def list_milestones(
    conn: psycopg.Connection, *, team_id: UUID | None = None, visible_only: bool = True
) -> list[dict[str, Any]]:
    """Jalons d'une équipe, ou de toutes (`team_id` vide) pour un affichage groupé."""
    filters = []
    if visible_only:
        filters.append("is_visible")
    if team_id is not None:
        filters.append("team_id = %(team_id)s")
    where = f"WHERE {' AND '.join(filters)}" if filters else ""
    return conn.execute(
        f"{SELECT_MILESTONE} {where} {MILESTONE_ORDER}", {"team_id": team_id}
    ).fetchall()


def replace_milestones(
    conn: psycopg.Connection, team_id: UUID, milestones: list[MilestoneIn]
) -> None:
    """
    Réécrit toute la chronologie de l'équipe, comme les phases d'un événement : le
    formulaire de l'équipe envoie la liste complète, il n'y a donc rien à fusionner.
    Sans commit : l'appelant valide la transaction avec le reste de l'équipe.
    """
    conn.execute("DELETE FROM team_milestones WHERE team_id = %s", (team_id,))
    for milestone in milestones:
        conn.execute(
            """
            INSERT INTO team_milestones (team_id, kind, happened_on, title, title_en, detail,
                                         detail_en, competition, place, place_to, url,
                                         sort_order, is_visible)
            VALUES (%(team_id)s, %(kind)s, %(happened_on)s, %(title)s, %(title_en)s, %(detail)s,
                    %(detail_en)s, %(competition)s, %(place)s, %(place_to)s, %(url)s,
                    %(sort_order)s, %(is_visible)s)
            """,
            {**milestone.model_dump(), "team_id": team_id},
        )


# --- Joueurs ----------------------------------------------------------------


def list_players(
    conn: psycopg.Connection,
    *,
    team_ids: Sequence[UUID] | None = None,
    without_team: bool = False,
    visible_only: bool = True,
    global_staff_only: bool = False,
    listed_only: bool = False,
) -> list[dict[str, Any]]:
    """
    Effectif. `team_ids` restreint aux joueurs d'au moins une de ces équipes (une personne
    de plusieurs équipes figure dans chacune), `without_team` aux joueurs sans équipe
    (staff, joueurs en pause), sinon tout le monde.

    `global_staff_only` (avec `without_team`) : ne garde que le staff global explicitement
    coché en administration (head coach, manager général, recruteur…) - c'est ce que la page
    publique Équipes demande pour sa section « sans équipe ». Un joueur communauté créé par
    le bot Discord du classement (`is_global_staff` à false) n'y figure donc jamais tant qu'un
    administrateur ne l'a pas coché ; l'administration, elle, les voit tous (`global_staff_only=False`).
    """
    filters = []
    if visible_only:
        filters.append("p.is_visible")
    if listed_only:
        # Une fiche sans équipe, sans staff global et sans compte Riot visible n'a rien à
        # montrer (inscrit au site qui n'a rien lié) : elle reste hors de la liste publique.
        filters.append(
            "(p.is_global_staff OR EXISTS (SELECT 1 FROM player_teams x WHERE x.player_id = p.id)"
            " OR EXISTS (SELECT 1 FROM riot_accounts a WHERE a.player_id = p.id AND a.is_visible))"
        )
    if team_ids is not None:
        filters.append(
            "EXISTS (SELECT 1 FROM player_teams pt "
            "WHERE pt.player_id = p.id AND pt.team_id = ANY(%(team_ids)s))"
        )
    elif without_team:
        filters.append("NOT EXISTS (SELECT 1 FROM player_teams pt WHERE pt.player_id = p.id)")
        if global_staff_only:
            filters.append("p.is_global_staff")
    where = f"WHERE {' AND '.join(filters)}" if filters else ""
    return conn.execute(
        f"{SELECT_PLAYER} {where} {PLAYER_ORDER}",
        {**PLAYER_ORDER_PARAMS, "team_ids": list(team_ids) if team_ids is not None else None},
    ).fetchall()


def list_players_by_discord(
    conn: psycopg.Connection, discord_ids: list[str]
) -> list[dict[str, Any]]:
    """
    Fiches VISIBLES reliées à ces Discord (organigramme de l'accueil), une par Discord : la
    plus ancienne fait foi, comme pour `get_player_by_discord`.
    """
    rows = conn.execute(
        f"{SELECT_PLAYER} WHERE p.is_visible AND p.discord_id = ANY(%s) ORDER BY p.created_at, p.id",
        (discord_ids,),
    ).fetchall()
    first: dict[str, dict[str, Any]] = {}
    for row in rows:
        first.setdefault(row["discord_id"], row)
    return list(first.values())


def get_player(conn: psycopg.Connection, player_id: UUID) -> dict[str, Any] | None:
    return conn.execute(f"{SELECT_PLAYER} WHERE p.id = %s", (player_id,)).fetchone()


def get_player_by_handle(conn: psycopg.Connection, handle: str) -> dict[str, Any] | None:
    """Recherche par pseudo, sans tenir compte de la casse (script en ligne de commande)."""
    return conn.execute(f"{SELECT_PLAYER} WHERE lower(p.handle) = lower(%s)", (handle,)).fetchone()


def get_player_by_discord(conn: psycopg.Connection, discord_id: str) -> dict[str, Any] | None:
    """
    Le joueur déjà rattaché à ce Discord, s'il existe (bot du classement, `/lier`).

    `discord_id` n'est pas une clé unique en base (rien n'empêche un administrateur de la
    saisir deux fois par erreur) : la plus ancienne fiche fait foi, pour rester stable d'un
    appel à l'autre.
    """
    return conn.execute(
        f"{SELECT_PLAYER} WHERE p.discord_id = %s ORDER BY p.created_at LIMIT 1", (discord_id,)
    ).fetchone()


def get_or_create_player_by_discord(
    conn: psycopg.Connection, discord_id: str, *, default_handle: str
) -> tuple[dict[str, Any], bool]:
    """
    Le joueur de ce Discord, retrouvé ou créé à la volée : jamais un compte Riot
    orphelin, la fiche existe et se gère tout de suite en administration (bot du
    classement `/lier`, page Compte du site). Renvoie `(player, created)`.
    """
    existing = get_player_by_discord(conn, discord_id)
    if existing is not None:
        return existing, False
    # Le pseudo Discord peut dépasser la limite d'un pseudo de fiche (64 contre 60).
    handle = default_handle.strip()[:60] or f"Discord {discord_id}"
    player = create_player(
        conn,
        PlayerIn(handle=handle, discord_id=discord_id, is_global_staff=False),
    )
    return player, True


def has_site_account(conn: psycopg.Connection, discord_id: str) -> bool:
    """Vrai si ce Discord s'est inscrit sur le site : sa fiche est alors son profil, à conserver."""
    return (
        conn.execute("SELECT 1 FROM users WHERE discord_id = %s", (discord_id,)).fetchone()
        is not None
    )


def discord_taken(
    conn: psycopg.Connection, discord_id: str | None, *, except_player: UUID | None = None
) -> bool:
    """Une autre fiche porte déjà ce Discord (la plus ancienne fait foi : un doublon serait ignoré)."""
    if discord_id is None:
        return False
    return (
        conn.execute(
            "SELECT 1 FROM players WHERE discord_id = %s AND id IS DISTINCT FROM %s LIMIT 1",
            (discord_id, except_player),
        ).fetchone()
        is not None
    )


def _player_fields(data: PlayerIn) -> dict[str, Any]:
    """Colonnes de `players` : les équipes ont leur propre table (`set_player_teams`)."""
    return {
        **data.model_dump(exclude={"team_ids"}),
        "socials": Jsonb(data.socials),
        "signature_champions": Jsonb(data.signature_champions),
    }


def set_player_teams(conn: psycopg.Connection, player_id: UUID, team_ids: Sequence[UUID]) -> None:
    """
    Remplace les équipes de la personne par cette liste (l'ordre fait la première équipe
    principale). Les lignes conservées gardent leur date d'ajout ; un identifiant d'équipe
    inconnu est ignoré. Sans commit : l'appelant valide avec le reste de la fiche.
    """
    ids = list(dict.fromkeys(team_ids))
    conn.execute(
        "DELETE FROM player_teams WHERE player_id = %s AND NOT (team_id = ANY(%s))",
        (player_id, ids),
    )
    for position, team_id in enumerate(ids):
        conn.execute(
            """
            INSERT INTO player_teams (player_id, team_id, sort_order)
            SELECT %(player_id)s, id, %(position)s FROM teams WHERE id = %(team_id)s
            ON CONFLICT (player_id, team_id) DO UPDATE SET sort_order = EXCLUDED.sort_order
            """,
            {"player_id": player_id, "team_id": team_id, "position": position},
        )


# Mention écrite dans la phrase signature d'une fiche verrouillée, pour que la modération
# se voie sur la fiche publique (FR et EN).
LOCK_QUOTE = "Le Cercle modération"
LOCK_QUOTE_EN = "Le Cercle moderation"


def apply_lock(data: PlayerIn, *, was_locked: bool) -> PlayerIn:
    """
    Applique le verrou de modération à une fiche saisie par un administrateur. Verrouillée,
    une fiche n'est jamais certifiée (donc plus de contribution possible). À la POSE du
    verrou seulement (pas à chaque enregistrement d'une fiche déjà verrouillée), la
    présentation et le récit sont effacés et la phrase signature porte la mention de modération.
    """
    if not data.is_locked:
        return data
    update: dict[str, Any] = {"is_approved": False}
    if not was_locked:
        update |= {
            "description": None,
            "description_en": None,
            "quote": LOCK_QUOTE,
            "quote_en": LOCK_QUOTE_EN,
            "signature_champions": [],
            "highlight": None,
            "highlight_en": None,
            "arrival": None,
            "arrival_en": None,
            "socials": {},
        }
    return data.model_copy(update=update)


def create_player(conn: psycopg.Connection, data: PlayerIn) -> dict[str, Any]:
    row = conn.execute(
        """
        INSERT INTO players (discord_id, handle, position, is_substitute, avatar_url,
                             country, description, description_en, quote, quote_en,
                             signature_champions, highlight, highlight_en, arrival, arrival_en,
                             socials, joined_on, sort_order, is_visible, is_global_staff,
                             is_approved, is_locked)
        VALUES (%(discord_id)s, %(handle)s, %(position)s, %(is_substitute)s,
                %(avatar_url)s, %(country)s, %(description)s, %(description_en)s, %(quote)s,
                %(quote_en)s, %(signature_champions)s, %(highlight)s, %(highlight_en)s,
                %(arrival)s, %(arrival_en)s, %(socials)s, %(joined_on)s, %(sort_order)s,
                %(is_visible)s, %(is_global_staff)s, %(is_approved)s, %(is_locked)s)
        RETURNING id
        """,
        _player_fields(data),
    ).fetchone()
    assert row is not None
    set_player_teams(conn, row["id"], data.team_ids)
    conn.commit()
    created = get_player(conn, row["id"])
    assert created is not None
    return created


def update_player(
    conn: psycopg.Connection, player_id: UUID, data: PlayerIn
) -> dict[str, Any] | None:
    row = conn.execute(
        """
        UPDATE players
        SET discord_id = %(discord_id)s, handle = %(handle)s,
            position = %(position)s, is_substitute = %(is_substitute)s,
            avatar_url = %(avatar_url)s, country = %(country)s, description = %(description)s,
            description_en = %(description_en)s, quote = %(quote)s, quote_en = %(quote_en)s,
            signature_champions = %(signature_champions)s, highlight = %(highlight)s,
            highlight_en = %(highlight_en)s, arrival = %(arrival)s, arrival_en = %(arrival_en)s,
            socials = %(socials)s, joined_on = %(joined_on)s,
            sort_order = %(sort_order)s, is_visible = %(is_visible)s,
            is_global_staff = %(is_global_staff)s, is_approved = %(is_approved)s,
            is_locked = %(is_locked)s, updated_at = now()
        WHERE id = %(id)s
        RETURNING id
        """,
        {**_player_fields(data), "id": player_id},
    ).fetchone()
    if row is not None:
        set_player_teams(conn, row["id"], data.team_ids)
    conn.commit()
    return get_player(conn, row["id"]) if row else None


def update_player_story(
    conn: psycopg.Connection, player_id: UUID, data: PlayerStoryIn
) -> dict[str, Any] | None:
    """
    Le récit seul, présentation comprise (page Compte, par le joueur lui-même) : aucune autre colonne n'est
    touchée, donc ni équipe, ni visibilité, ni certification.
    """
    row = conn.execute(
        """
        UPDATE players
        SET description = %(description)s, description_en = %(description_en)s,
            quote = %(quote)s, quote_en = %(quote_en)s,
            signature_champions = %(signature_champions)s, highlight = %(highlight)s,
            highlight_en = %(highlight_en)s, arrival = %(arrival)s, arrival_en = %(arrival_en)s,
            socials = %(socials)s, updated_at = now()
        WHERE id = %(id)s
        RETURNING id
        """,
        {
            **data.model_dump(),
            "socials": Jsonb(data.socials),
            "signature_champions": Jsonb(data.signature_champions),
            "id": player_id,
        },
    ).fetchone()
    conn.commit()
    return get_player(conn, row["id"]) if row else None


def update_player_position(conn: psycopg.Connection, player_id: UUID, position: str) -> None:
    """Le poste seul (page Compte, par le joueur lui-même) : aucune autre colonne n'est touchée."""
    conn.execute(
        "UPDATE players SET position = %s, updated_at = now() WHERE id = %s",
        (position, player_id),
    )
    conn.commit()


def update_player_profile(
    conn: psycopg.Connection, player_id: UUID, data: PlayerProfileIn
) -> dict[str, Any] | None:
    """Pseudo, pays et date d'arrivée seuls (page Compte, par le joueur lui-même)."""
    row = conn.execute(
        """
        UPDATE players
        SET handle = %(handle)s, country = %(country)s, joined_on = %(joined_on)s,
            updated_at = now()
        WHERE id = %(id)s
        RETURNING id
        """,
        {**data.model_dump(), "id": player_id},
    ).fetchone()
    conn.commit()
    return get_player(conn, row["id"]) if row else None


def delete_player(conn: psycopg.Connection, player_id: UUID) -> bool:
    """
    Supprime la fiche ET ses comptes Riot (avec leurs rangs et leurs parties, en
    cascade).

    Décision développeur du 2026-09-23 : les comptes étaient auparavant conservés,
    simplement détachés. Le PUUID étant unique, le même Riot ID revenait alors en
    doublon et la fiche ne pouvait pas être recréée à l'identique. Les comptes de la
    communauté ne sont pas concernés : ils n'ont pas de `player_id`.
    """
    conn.execute("DELETE FROM riot_accounts WHERE player_id = %s", (player_id,))
    deleted = conn.execute(
        "DELETE FROM players WHERE id = %s RETURNING id", (player_id,)
    ).fetchone()
    conn.commit()
    return deleted is not None
