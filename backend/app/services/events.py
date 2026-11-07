"""
Événements (tables `events`, `event_stages`, `event_matches`, `event_results`, `event_images`) :
lecture publique et gestion par l'administration.

Le statut d'un événement (`phase`) n'est pas stocké : il se déduit des dates à chaque lecture,
pour ne jamais être en retard sur l'horloge.
- à venir : `starts_at` dans le futur ;
- en cours : commencé et pas fini - la fin est `ends_at`, ou à défaut `starts_at` +
  DEFAULT_DURATION_HOURS ;
- terminé : le reste.
Un événement annulé garde sa phase (il reste visible, marqué « annulé »).
"""

from typing import Any, Literal
from uuid import UUID

import psycopg
from psycopg.errors import UniqueViolation

from app.models.event import (
    FREE_FORMAT,
    MAX_NEXT_MATCHES,
    TABLE_FORMATS,
    EventImage,
    EventIn,
    GroupStanding,
    Match,
    NextMatch,
    ParticipantIn,
    PointsRow,
    Result,
    StageOut,
    StandingRow,
    TeamRef,
)
from app.services import brackets
from app.services.media import logo_color
from app.services.posts import MAX_SLUG_ATTEMPTS, SlugTaken, candidate_slug, slugify

# Durée d'un événement sans heure de fin annoncée - réglage isolé.
DEFAULT_DURATION_HOURS = 3
# Un match planifié reste « à venir » (donc en cours) ce nombre d'heures après son début, tant que
# son résultat n'est pas saisi : une rencontre au meilleur de 5 dure rarement plus.
LIVE_WINDOW_HOURS = 4

SELECT_EVENT = f"""
    SELECT e.id, e.slug, e.type, e.title, e.title_en, e.summary, e.summary_en, e.body, e.body_en,
           e.game, e.location, e.prize, e.prize_en, e.cover_url, e.starts_at, e.ends_at,
           e.is_cancelled, e.registration_status, e.registration_url, e.stream_url,
           e.bracket_url, e.rules, e.rules_en, e.rules_url, e.rules_file_url, e.published_at, e.created_at, e.updated_at,
           CASE
               WHEN e.starts_at > now() THEN 'upcoming'
               WHEN now() < COALESCE(e.ends_at, e.starts_at + interval '{DEFAULT_DURATION_HOURS} hours')
                   THEN 'ongoing'
               ELSE 'past'
           END AS phase,
           (
               EXISTS (
                   SELECT 1 FROM event_stages s JOIN event_matches m ON m.stage_id = s.id
                   WHERE s.event_id = e.id
               )
               OR EXISTS (
                   SELECT 1 FROM event_stages s JOIN event_standings x ON x.stage_id = s.id
                   WHERE s.event_id = e.id
               )
           ) AS has_bracket,
           (
               EXISTS (SELECT 1 FROM event_results r WHERE r.event_id = e.id)
               OR EXISTS (SELECT 1 FROM event_images i WHERE i.event_id = e.id)
           ) AS has_results,
           -- La mise en avant cesse d'elle-même à la fin de l'événement (ou s'il est annulé).
           (
               e.is_featured AND NOT e.is_cancelled
               AND (
                   e.starts_at > now()
                   OR now() < COALESCE(e.ends_at, e.starts_at + interval '{DEFAULT_DURATION_HOURS} hours')
               )
           ) AS is_featured
    FROM events e
"""
PUBLISHED = "x.published_at IS NOT NULL AND x.published_at <= now()"

PhaseFilter = Literal["upcoming", "ongoing", "past"]


# --- Lecture publique --------------------------------------------------------


def list_public(
    conn: psycopg.Connection,
    phase: PhaseFilter | None,
    event_type: str | None,
    include_cancelled: bool,
    limit: int,
    offset: int,
) -> tuple[list[dict[str, Any]], int]:
    """Événements publiés ; à venir et en cours du plus proche au plus lointain, terminés du
    plus récent au plus ancien (sans filtre de phase : du plus récent au plus ancien)."""
    where = (
        f"{PUBLISHED} AND (%(phase)s::text IS NULL OR x.phase = %(phase)s) "
        "AND (%(type)s::text IS NULL OR x.type = %(type)s) "
        "AND (%(cancelled)s OR NOT x.is_cancelled)"
    )
    direction = "ASC" if phase in ("upcoming", "ongoing") else "DESC"
    # Les événements mis en avant passent devant, avant l'ordre chronologique.
    featured = "x.is_featured DESC, " if phase in ("upcoming", "ongoing") else ""
    params = {
        "phase": phase,
        "type": event_type,
        "cancelled": include_cancelled,
        "limit": limit,
        "offset": offset,
    }
    rows = conn.execute(
        f"SELECT x.* FROM ({SELECT_EVENT}) x WHERE {where} "
        f"ORDER BY {featured}x.starts_at {direction}, x.id LIMIT %(limit)s OFFSET %(offset)s",
        params,
    ).fetchall()
    total = conn.execute(
        f"SELECT count(*) AS n FROM ({SELECT_EVENT}) x WHERE {where}", params
    ).fetchone()
    return rows, total["n"] if total else 0


def get_public(conn: psycopg.Connection, slug: str) -> dict[str, Any] | None:
    return conn.execute(
        f"SELECT x.* FROM ({SELECT_EVENT}) x WHERE x.slug = %s AND {PUBLISHED}", (slug,)
    ).fetchone()


def _logo_directory(
    conn: psycopg.Connection, event_ids: list[UUID]
) -> tuple[dict[UUID, dict[str, str | None]], dict[str, tuple[str, str | None, str | None]]]:
    """Logos saisis par événement (clé : nom en minuscules) et équipes visibles du Cercle (clé :
    nom en minuscules -> (slug, logo, couleur)) : de quoi reconnaître une équipe interne à son nom."""
    custom: dict[UUID, dict[str, str | None]] = {}
    for row in conn.execute(
        "SELECT event_id, name, logo_url FROM event_participants WHERE event_id = ANY(%s)",
        (event_ids,),
    ).fetchall():
        custom.setdefault(row["event_id"], {})[row["name"].lower()] = row["logo_url"]
    internal = {
        row["name"].lower(): (row["slug"], row["logo_url"], row["color"])
        for row in conn.execute(
            "SELECT slug, name, logo_url, color FROM teams WHERE is_visible"
        ).fetchall()
    }
    return custom, internal


def _logo_of(
    name: str | None,
    custom: dict[str, str | None],
    internal: dict[str, tuple[str, str | None, str | None]],
) -> str | None:
    """Logo saisi pour l'événement s'il y en a un, sinon logo de l'équipe du Cercle du même nom."""
    if not name:
        return None
    key = name.lower()
    return custom.get(key) or (internal.get(key) or (None, None, None))[1]


def _color_of(
    name: str | None,
    custom: dict[str, str | None],
    internal: dict[str, tuple[str, str | None, str | None]],
) -> str | None:
    """Couleur de l'équipe du Cercle du même nom ; à défaut (équipe externe), moyenne des couleurs
    au centre de son logo. None sans logo, ou si le logo n'a pas de couleur (blanc, noir, gris)."""
    key = (name or "").lower()
    return (internal.get(key) or (None, None, None))[2] or logo_color(custom.get(key))


def load_content(
    conn: psycopg.Connection, event_id: UUID
) -> tuple[list[StageOut], list[Result], list[EventImage], list[TeamRef], list[ParticipantIn]]:
    """Phases (avec leurs matchs et le classement des poules), podium, visuels, logos des
    équipes citées et participants saisis."""
    match_rows = conn.execute(
        """
        SELECT m.stage_id, m.bracket, m.group_name, m.round_no, m.match_no, m.a_name, m.b_name,
               m.a_score, m.b_score, m.winner, m.is_bye, m.starts_at, m.best_of, m.status,
               m.win_points, m.loss_points
        FROM event_matches m JOIN event_stages s ON s.id = m.stage_id
        WHERE s.event_id = %s
        ORDER BY m.bracket, m.group_name, m.round_no, m.match_no
        """,
        (event_id,),
    ).fetchall()
    matches_by_stage: dict[UUID, list[Match]] = {}
    for row in match_rows:
        stage_id = row.pop("stage_id")
        matches_by_stage.setdefault(stage_id, []).append(Match(**row))

    standing_rows = conn.execute(
        """
        SELECT x.stage_id, x.group_name, x.name, x.wins, x.losses
        FROM event_standings x JOIN event_stages s ON s.id = x.stage_id
        WHERE s.event_id = %s
        ORDER BY x.group_name, x.sort_order, x.id
        """,
        (event_id,),
    ).fetchall()
    manual_by_stage: dict[UUID, dict[str, list[StandingRow]]] = {}
    for row in standing_rows:
        stage_id, group = row.pop("stage_id"), row.pop("group_name")
        manual_by_stage.setdefault(stage_id, {}).setdefault(group, []).append(StandingRow(**row))

    point_rows = conn.execute(
        """
        SELECT p.stage_id, p.group_name, p.name, p.points
        FROM event_points p JOIN event_stages s ON s.id = p.stage_id
        WHERE s.event_id = %s
        ORDER BY p.group_name, lower(p.name)
        """,
        (event_id,),
    ).fetchall()
    points_by_stage: dict[UUID, list[PointsRow]] = {}
    for row in point_rows:
        stage_id = row.pop("stage_id")
        points_by_stage.setdefault(stage_id, []).append(PointsRow(**row))

    stage_rows = conn.execute(
        "SELECT id, name, name_en, format, counts_toward FROM event_stages WHERE event_id = %s "
        "ORDER BY sort_order, id",
        (event_id,),
    ).fetchall()
    # Un championnat compte aussi les matchs des phases en format libre qui l'alimentent (phase
    # retour particulière) : un seul classement pour les deux phases.
    fed_by: dict[int, list[Match]] = {}
    for row in stage_rows:
        target = row["counts_toward"]
        if (
            row["format"] == FREE_FORMAT
            and target is not None
            and target < len(stage_rows)
            and stage_rows[target]["format"] == "league"
        ):
            fed_by.setdefault(target, []).extend(matches_by_stage.get(row["id"], []))

    stages: list[StageOut] = []
    for index, row in enumerate(stage_rows):
        matches = matches_by_stage.get(row["id"], [])
        manual = [
            GroupStanding(group_name=group, rows=rows)
            for group, rows in manual_by_stage.get(row["id"], {}).items()
        ]
        # Le classement saisi à la main prime sur celui que les matchs permettent de calculer.
        adjusted = points_by_stage.get(row["id"], [])
        points = {(p.group_name, p.name.lower()): p.points for p in adjusted}
        computed = (
            brackets.standings([*matches, *fed_by.get(index, [])], points)
            if row["format"] in (*TABLE_FORMATS, FREE_FORMAT)
            else []
        )
        # Classement saisi à la main : l'ordre est celui de la saisie, les points sont les siens ou ceux des victoires.
        for table in manual:
            for line in table.rows:
                line.points = brackets.apply_points(table.group_name, line, points)
        stages.append(
            StageOut(
                name=row["name"],
                name_en=row["name_en"],
                format=row["format"],
                matches=matches,
                manual_standings=manual,
                manual_points=adjusted,
                counts_toward=row["counts_toward"],
                standings=manual or computed,
            )
        )
    # Format libre rattaché à un championnat : il affiche le classement de ce championnat.
    for stage in stages:
        target = stage.counts_toward
        if stage.format == FREE_FORMAT and target is not None and target in fed_by:
            stage.standings = stages[target].standings
    results = [
        Result(**row)
        for row in conn.execute(
            "SELECT place, place_to, name, detail FROM event_results WHERE event_id = %s "
            "ORDER BY place, lower(name), id",
            (event_id,),
        ).fetchall()
    ]
    images = [
        EventImage(**row)
        for row in conn.execute(
            "SELECT url, caption FROM event_images WHERE event_id = %s ORDER BY sort_order, id",
            (event_id,),
        ).fetchall()
    ]
    participants = [
        ParticipantIn(**row)
        for row in conn.execute(
            "SELECT name, logo_url FROM event_participants WHERE event_id = %s "
            "ORDER BY sort_order, id",
            (event_id,),
        ).fetchall()
    ]
    custom, internal = _logo_directory(conn, [event_id])
    mine = custom.get(event_id, {})
    # Tous les noms cités (matchs, classements, participants saisis), dans l'ordre d'apparition.
    names: dict[str, str] = {}
    for stage in stages:
        for match in stage.matches:
            for name in (match.a_name, match.b_name):
                if name:
                    names.setdefault(name.lower(), name)
        for table in stage.standings:
            for line in table.rows:
                names.setdefault(line.name.lower(), line.name)
    for participant in participants:
        names.setdefault(participant.name.lower(), participant.name)
    teams = [
        TeamRef(
            name=name,
            logo_url=_logo_of(name, mine, internal),
            team_slug=(internal.get(key) or (None, None, None))[0],
            color=_color_of(name, mine, internal),
        )
        for key, name in names.items()
    ]
    return stages, results, images, teams, participants


def next_matches(conn: psycopg.Connection, event_ids: list[UUID]) -> dict[UUID, list[NextMatch]]:
    """Les prochains matchs planifiés de chaque événement : pas joués (aucun vainqueur), ni
    reportés, ni exempts. Un match commencé depuis moins de LIVE_WINDOW_HOURS reste « à venir »
    (il est peut-être en cours) tant que son résultat n'est pas saisi."""
    if not event_ids:
        return {}
    rows = conn.execute(
        f"""
        SELECT s.event_id, m.starts_at, m.round_no, m.a_name, m.b_name, m.best_of
        FROM event_matches m JOIN event_stages s ON s.id = m.stage_id
        WHERE s.event_id = ANY(%s) AND m.starts_at IS NOT NULL AND m.winner IS NULL
              AND NOT m.is_bye AND m.status IS DISTINCT FROM 'postponed'
              AND m.starts_at > now() - interval '{LIVE_WINDOW_HOURS} hours'
        ORDER BY m.starts_at, m.round_no, m.match_no
        """,
        (event_ids,),
    ).fetchall()
    custom, internal = _logo_directory(conn, event_ids)
    result: dict[UUID, list[NextMatch]] = {}
    for row in rows:
        upcoming = result.setdefault(row["event_id"], [])
        if len(upcoming) >= MAX_NEXT_MATCHES:
            continue
        mine = custom.get(row["event_id"], {})
        upcoming.append(
            NextMatch(
                starts_at=row["starts_at"],
                round_no=row["round_no"],
                a_name=row["a_name"],
                b_name=row["b_name"],
                a_logo_url=_logo_of(row["a_name"], mine, internal),
                b_logo_url=_logo_of(row["b_name"], mine, internal),
                a_color=_color_of(row["a_name"], mine, internal),
                b_color=_color_of(row["b_name"], mine, internal),
                best_of=row["best_of"],
            )
        )
    return result


# --- Administration ----------------------------------------------------------


def list_admin(conn: psycopg.Connection) -> list[dict[str, Any]]:
    return conn.execute(f"SELECT x.* FROM ({SELECT_EVENT}) x ORDER BY x.starts_at DESC").fetchall()


def get_admin(conn: psycopg.Connection, event_id: UUID) -> dict[str, Any] | None:
    return conn.execute(
        f"SELECT x.* FROM ({SELECT_EVENT}) x WHERE x.id = %s", (event_id,)
    ).fetchone()


def _fields(data: EventIn) -> dict[str, Any]:
    return {
        "type": data.type,
        "title": data.title,
        "title_en": data.title_en,
        "summary": data.summary,
        "summary_en": data.summary_en,
        "body": data.body,
        "body_en": data.body_en,
        "game": data.game,
        "location": data.location,
        "prize": data.prize,
        "prize_en": data.prize_en,
        "cover_url": data.cover_url,
        "starts_at": data.starts_at,
        "ends_at": data.ends_at,
        "is_cancelled": data.is_cancelled,
        "registration_status": data.registration_status,
        "registration_url": data.registration_url,
        "stream_url": data.stream_url,
        "bracket_url": data.bracket_url,
        "rules": data.rules,
        "rules_en": data.rules_en,
        "rules_url": data.rules_url,
        "rules_file_url": data.rules_file_url,
        "is_featured": data.is_featured,
        "is_published": data.is_published,
    }


def _replace_content(conn: psycopg.Connection, event_id: UUID, data: EventIn) -> None:
    """Remplace phases, matchs, podium et visuels par ceux de la saisie (petits volumes)."""
    conn.execute("DELETE FROM event_stages WHERE event_id = %s", (event_id,))  # matchs en cascade
    conn.execute("DELETE FROM event_results WHERE event_id = %s", (event_id,))
    conn.execute("DELETE FROM event_images WHERE event_id = %s", (event_id,))
    conn.execute("DELETE FROM event_participants WHERE event_id = %s", (event_id,))
    for order, stage in enumerate(data.stages, start=1):
        row = conn.execute(
            "INSERT INTO event_stages (event_id, sort_order, name, name_en, format, counts_toward) "
            "VALUES (%s, %s, %s, %s, %s, %s) RETURNING id",
            (event_id, order, stage.name, stage.name_en, stage.format, stage.counts_toward),
        ).fetchone()
        assert row is not None
        # Vainqueurs et emplacements alimentés recalculés : la base ne garde que du cohérent.
        matches = brackets.propagate(stage.format, stage.matches)
        with conn.cursor() as cursor:
            cursor.executemany(
                """
                INSERT INTO event_matches (stage_id, bracket, group_name, round_no, match_no,
                                           a_name, b_name, a_score, b_score, winner, is_bye,
                                           starts_at, best_of, status, win_points, loss_points)
                VALUES (%(stage_id)s, %(bracket)s, %(group_name)s, %(round_no)s, %(match_no)s,
                        %(a_name)s, %(b_name)s, %(a_score)s, %(b_score)s, %(winner)s, %(is_bye)s,
                        %(starts_at)s, %(best_of)s, %(status)s, %(win_points)s, %(loss_points)s)
                """,
                [{**match.model_dump(), "stage_id": row["id"]} for match in matches],
            )
        with conn.cursor() as cursor:
            cursor.executemany(
                """
                INSERT INTO event_standings (stage_id, group_name, sort_order, name, wins, losses)
                VALUES (%(stage_id)s, %(group_name)s, %(sort_order)s, %(name)s, %(wins)s,
                        %(losses)s)
                """,
                [
                    {
                        **line.model_dump(),
                        "stage_id": row["id"],
                        "group_name": table.group_name,
                        "sort_order": rank,
                    }
                    for table in stage.manual_standings
                    for rank, line in enumerate(table.rows, start=1)
                ],
            )
            cursor.executemany(
                "INSERT INTO event_points (stage_id, group_name, name, points) "
                "VALUES (%(stage_id)s, %(group_name)s, %(name)s, %(points)s)",
                [{**line.model_dump(), "stage_id": row["id"]} for line in stage.manual_points],
            )
    with conn.cursor() as cursor:
        cursor.executemany(
            "INSERT INTO event_results (event_id, place, place_to, name, detail) "
            "VALUES (%(event_id)s, %(place)s, %(place_to)s, %(name)s, %(detail)s)",
            [{**result.model_dump(), "event_id": event_id} for result in data.results],
        )
        cursor.executemany(
            "INSERT INTO event_images (event_id, url, caption, sort_order) "
            "VALUES (%(event_id)s, %(url)s, %(caption)s, %(sort_order)s)",
            [
                {**image.model_dump(), "event_id": event_id, "sort_order": order}
                for order, image in enumerate(data.images)
            ],
        )
        cursor.executemany(
            "INSERT INTO event_participants (event_id, name, logo_url, sort_order) "
            "VALUES (%(event_id)s, %(name)s, %(logo_url)s, %(sort_order)s)",
            [
                {**participant.model_dump(), "event_id": event_id, "sort_order": order}
                for order, participant in enumerate(data.participants, start=1)
            ],
        )


def create(conn: psycopg.Connection, data: EventIn) -> dict[str, Any]:
    """
    Crée un événement. Sans slug demandé, il vient du titre et reçoit un suffixe numérique si
    l'adresse existe déjà ; avec un slug explicite déjà pris, lève `SlugTaken`.
    """
    base = data.slug or slugify(data.title)
    attempts = 1 if data.slug else MAX_SLUG_ATTEMPTS
    for attempt in range(1, attempts + 1):
        try:
            with conn.transaction():  # point de sauvegarde : l'échec n'annule pas le reste
                row = conn.execute(
                    """
                    INSERT INTO events (slug, type, title, title_en, summary, summary_en, body,
                                        body_en, game, location, prize, prize_en, cover_url,
                                        starts_at, ends_at, is_cancelled, registration_status,
                                        registration_url, stream_url, bracket_url, rules,
                                        rules_en, rules_url, rules_file_url, is_featured,
                                        published_at)
                    VALUES (%(slug)s, %(type)s, %(title)s, %(title_en)s, %(summary)s,
                            %(summary_en)s, %(body)s, %(body_en)s, %(game)s, %(location)s,
                            %(prize)s, %(prize_en)s, %(cover_url)s, %(starts_at)s, %(ends_at)s,
                            %(is_cancelled)s, %(registration_status)s, %(registration_url)s,
                            %(stream_url)s, %(bracket_url)s, %(rules)s, %(rules_en)s,
                            %(rules_url)s, %(rules_file_url)s, %(is_featured)s,
                            CASE WHEN %(is_published)s THEN now() END)
                    RETURNING id
                    """,
                    {**_fields(data), "slug": candidate_slug(base, attempt)},
                ).fetchone()
                assert row is not None
                _replace_content(conn, row["id"], data)
        except UniqueViolation:
            continue
        conn.commit()
        created = get_admin(conn, row["id"])
        assert created is not None
        return created
    raise SlugTaken(base)


def update(conn: psycopg.Connection, event_id: UUID, data: EventIn) -> dict[str, Any] | None:
    """Modifie un événement ; le slug ne change que s'il est explicitement fourni. La date de
    publication est celle de la première publication (un brouillon repassé en ligne la garde)."""
    try:
        with conn.transaction():
            row = conn.execute(
                """
                UPDATE events
                SET type = %(type)s, title = %(title)s, title_en = %(title_en)s,
                    summary = %(summary)s, summary_en = %(summary_en)s, body = %(body)s,
                    body_en = %(body_en)s, game = %(game)s, location = %(location)s,
                    prize = %(prize)s, prize_en = %(prize_en)s, cover_url = %(cover_url)s,
                    starts_at = %(starts_at)s, ends_at = %(ends_at)s,
                    is_cancelled = %(is_cancelled)s,
                    registration_status = %(registration_status)s,
                    registration_url = %(registration_url)s, stream_url = %(stream_url)s,
                    bracket_url = %(bracket_url)s, rules = %(rules)s, rules_en = %(rules_en)s,
                    rules_url = %(rules_url)s, rules_file_url = %(rules_file_url)s,
                    is_featured = %(is_featured)s, slug = COALESCE(%(slug)s, slug),
                    published_at = CASE WHEN %(is_published)s
                                        THEN COALESCE(published_at, now()) END,
                    updated_at = now()
                WHERE id = %(id)s
                RETURNING id
                """,
                {**_fields(data), "slug": data.slug, "id": event_id},
            ).fetchone()
            if row:
                _replace_content(conn, event_id, data)
    except UniqueViolation as error:
        raise SlugTaken(data.slug or "") from error
    conn.commit()
    return get_admin(conn, row["id"]) if row else None


def delete(conn: psycopg.Connection, event_id: UUID) -> bool:
    deleted = conn.execute("DELETE FROM events WHERE id = %s RETURNING id", (event_id,)).fetchone()
    conn.commit()
    return deleted is not None
