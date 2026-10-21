"""
Coaching (Lot 2, docs/coaching.md) : réglages, profils de coachs, offres, disponibilités et
créneaux libres. Les réservations sont dans app/services/coaching_bookings.py.

Les créneaux ne sont jamais stockés : ils sont calculés à la demande (app/services/
coaching_slots.py) à partir de la semaine type, des exceptions et des réservations en cours.
"""

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID
from zoneinfo import ZoneInfo

import psycopg
from psycopg.errors import UniqueViolation
from psycopg.types.json import Jsonb

from app.models.coaching import (
    AvailabilityRuleIn,
    CoachAdminIn,
    CoachCreateIn,
    CoachingSettingsIn,
    CoachProfileIn,
    ExceptionIn,
    OfferIn,
)
from app.services import coaching_slots as slots
from app.services.posts import candidate_slug, slugify

MAX_SLUG_ATTEMPTS = 50
# Adresses prises par les pages du module (/coaching/espace, /coaching/mes-seances…) : jamais un profil.
RESERVED_SLUGS = frozenset({"espace", "mes-seances", "autorisation"})

# Le paiement arrive à la phase 2 (Stripe Connect) : d'ici là, toute offre est gratuite, pour
# qu'aucun argent ne circule hors de la plateforme. Passer à True avec le flux de paiement.
PAYMENTS_AVAILABLE = False

# Valeurs par défaut des réglages, surchargées par la table `coaching_settings`.
DEFAULT_SETTINGS: dict[str, int] = {
    "commission_bp": 1000,  # 10 %
    "hold_minutes": 15,
    "guardian_hold_hours": 48,
    "min_notice_hours": 12,
    "free_cancel_hours": 24,
    "min_age": 13,
    "price_min_cents": 0,
    "price_max_cents": 0,  # 0 = pas de plafond
    "slot_step_minutes": 30,
    "booking_horizon_days": 60,
    "max_active_bookings": 5,
}


class SlugTaken(Exception):
    """L'adresse demandée explicitement est déjà utilisée par un autre coach."""


class UnknownUser(Exception):
    """Aucun compte du site n'a cet identifiant Discord."""


class AlreadyCoach(Exception):
    """Ce compte a déjà un profil de coach."""


class PriceNotAllowed(Exception):
    """Prix refusé (paiement pas encore ouvert, ou hors du plancher et du plafond)."""


class IncompleteProfile(Exception):
    """Profil pas prêt pour la validation : `problems` liste ce qui manque."""

    def __init__(self, problems: list[str]) -> None:
        super().__init__(", ".join(problems))
        self.problems = problems


# --- Réglages ------------------------------------------------------------------------


def get_settings(conn: psycopg.Connection) -> dict[str, int]:
    values = dict(DEFAULT_SETTINGS)
    for row in conn.execute("SELECT key, value FROM coaching_settings").fetchall():
        if row["key"] in values and isinstance(row["value"], int):
            values[row["key"]] = row["value"]
    return values


def update_settings(conn: psycopg.Connection, data: CoachingSettingsIn) -> dict[str, int]:
    for key, value in data.model_dump(exclude_none=True).items():
        conn.execute(
            """
            INSERT INTO coaching_settings (key, value) VALUES (%s, %s)
            ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
            """,
            (key, Jsonb(value)),
        )
    conn.commit()
    return get_settings(conn)


# --- Profils -------------------------------------------------------------------------

SELECT_COACH = """
    SELECT c.*, u.discord_id, u.avatar_url AS user_avatar_url
    FROM coaches c JOIN users u ON u.id = c.user_id
"""


def get_by_id(conn: psycopg.Connection, coach_id: UUID) -> dict[str, Any] | None:
    return conn.execute(f"{SELECT_COACH} WHERE c.id = %s", (coach_id,)).fetchone()


def get_by_slug(conn: psycopg.Connection, slug: str) -> dict[str, Any] | None:
    return conn.execute(f"{SELECT_COACH} WHERE c.slug = %s", (slug,)).fetchone()


def get_by_user(conn: psycopg.Connection, user_id: UUID) -> dict[str, Any] | None:
    return conn.execute(f"{SELECT_COACH} WHERE c.user_id = %s", (user_id,)).fetchone()


def list_admin(conn: psycopg.Connection) -> list[dict[str, Any]]:
    return conn.execute(f"{SELECT_COACH} ORDER BY lower(c.display_name), c.id").fetchall()


def create_coach(conn: psycopg.Connection, data: CoachCreateIn) -> dict[str, Any]:
    user = conn.execute("SELECT id FROM users WHERE discord_id = %s", (data.discord_id,)).fetchone()
    if user is None:
        raise UnknownUser
    if conn.execute("SELECT 1 FROM coaches WHERE user_id = %s", (user["id"],)).fetchone():
        raise AlreadyCoach
    base = data.slug or slugify(data.display_name)
    if base in RESERVED_SLUGS:
        if data.slug:
            raise SlugTaken
        base = f"{base}-coach"
    attempts = 1 if data.slug else MAX_SLUG_ATTEMPTS
    for attempt in range(1, attempts + 1):
        try:
            with conn.transaction():
                row = conn.execute(
                    """
                    INSERT INTO coaches (user_id, player_id, slug, display_name, status,
                                         employment_type, is_cercle_member)
                    VALUES (%s, %s, %s, %s, %s, %s, %s) RETURNING id
                    """,
                    (
                        user["id"],
                        data.player_id,
                        candidate_slug(base, attempt),
                        data.display_name.strip(),
                        data.status or "draft",
                        data.employment_type or "independent",
                        bool(data.is_cercle_member),
                    ),
                ).fetchone()
        except UniqueViolation as error:
            if "user_id" in str(error):
                raise AlreadyCoach from None
            continue
        assert row is not None
        conn.commit()
        created = get_by_id(conn, row["id"])
        assert created is not None
        return created
    raise SlugTaken


def admin_update(
    conn: psycopg.Connection, coach_id: UUID, data: CoachAdminIn
) -> dict[str, Any] | None:
    changes = data.model_dump(exclude_unset=True)
    if "slug" in changes and changes["slug"] is None:
        del changes["slug"]
    if changes.get("slug") in RESERVED_SLUGS:
        raise SlugTaken
    for key in ("status", "employment_type", "is_cercle_member"):
        if key in changes and changes[key] is None:
            del changes[key]
    if changes:
        assignments = ", ".join(f"{column} = %({column})s" for column in changes)
        try:
            conn.execute(
                f"UPDATE coaches SET {assignments}, updated_at = now() WHERE id = %(id)s",
                {**changes, "id": coach_id},
            )
        except UniqueViolation:
            conn.rollback()
            raise SlugTaken from None
        conn.commit()
    return get_by_id(conn, coach_id)


def list_references(conn: psycopg.Connection, coach_id: UUID) -> list[dict[str, Any]]:
    return conn.execute(
        """
        SELECT id, kind, title, organisation, placement, year, url, verified_at
        FROM coach_references WHERE coach_id = %s
        ORDER BY sort_order, year DESC NULLS LAST, created_at, id
        """,
        (coach_id,),
    ).fetchall()


def update_profile(
    conn: psycopg.Connection, coach_id: UUID, data: CoachProfileIn
) -> dict[str, Any]:
    """Enregistre le profil et remplace les références ; une référence inchangée reste vérifiée."""
    fields = data.model_dump(exclude={"references"})
    conn.execute(
        """
        UPDATE coaches SET display_name = %(display_name)s, headline = %(headline)s,
               headline_en = %(headline_en)s, bio = %(bio)s, bio_en = %(bio_en)s,
               photo_url = %(photo_url)s, banner_url = %(banner_url)s,
               intro_video_url = %(intro_video_url)s, languages = %(languages)s,
               roles = %(roles)s, specialties = %(specialties)s, timezone = %(timezone)s,
               auto_confirm = %(auto_confirm)s, meeting_url = %(meeting_url)s,
               siret = %(siret)s, legal_name = %(legal_name)s, updated_at = now()
        WHERE id = %(id)s
        """,
        {**fields, "id": coach_id},
    )
    verified = {
        (r["kind"], r["title"], r["organisation"], r["year"]): (r["verified_at"], r["verified_by"])
        for r in conn.execute(
            "SELECT kind, title, organisation, year, verified_at, verified_by "
            "FROM coach_references WHERE coach_id = %s AND verified_at IS NOT NULL",
            (coach_id,),
        ).fetchall()
    }
    conn.execute("DELETE FROM coach_references WHERE coach_id = %s", (coach_id,))
    for position, reference in enumerate(data.references):
        proof = verified.get(
            (reference.kind, reference.title, reference.organisation, reference.year)
        )
        conn.execute(
            """
            INSERT INTO coach_references (coach_id, kind, title, organisation, placement, year,
                                          url, sort_order, verified_at, verified_by)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (
                coach_id,
                reference.kind,
                reference.title,
                reference.organisation,
                reference.placement,
                reference.year,
                reference.url,
                position,
                proof[0] if proof else None,
                proof[1] if proof else None,
            ),
        )
    conn.commit()
    row = get_by_id(conn, coach_id)
    assert row is not None
    return row


def verify_reference(
    conn: psycopg.Connection, coach_id: UUID, reference_id: UUID, verifier: UUID, verified: bool
) -> dict[str, Any] | None:
    return conn.execute(
        """
        UPDATE coach_references
        SET verified_at = CASE WHEN %s THEN now() END, verified_by = CASE WHEN %s THEN %s END
        WHERE id = %s AND coach_id = %s
        RETURNING id, kind, title, organisation, placement, year, url, verified_at
        """,
        (verified, verified, verifier, reference_id, coach_id),
    ).fetchone()


def completeness_problems(conn: psycopg.Connection, coach: dict[str, Any]) -> list[str]:
    """Ce qui manque pour soumettre le profil à la validation de l'administration."""
    problems = []
    if not (coach["headline"] and coach["bio"]):
        problems.append("headline_and_bio")
    if not coach["roles"]:
        problems.append("roles")
    if coach["employment_type"] == "independent" and not coach["siret"]:
        problems.append("siret")
    if not conn.execute(
        "SELECT 1 FROM coach_offers WHERE coach_id = %s AND is_active", (coach["id"],)
    ).fetchone():
        problems.append("offer")
    if not conn.execute(
        "SELECT 1 FROM coach_availability_rules WHERE coach_id = %s", (coach["id"],)
    ).fetchone():
        problems.append("availability")
    return problems


def submit_for_review(conn: psycopg.Connection, coach: dict[str, Any]) -> dict[str, Any]:
    problems = completeness_problems(conn, coach)
    if problems:
        raise IncompleteProfile(problems)
    if coach["status"] == "draft":
        conn.execute(
            "UPDATE coaches SET status = 'pending', updated_at = now() WHERE id = %s",
            (coach["id"],),
        )
        conn.commit()
    row = get_by_id(conn, coach["id"])
    assert row is not None
    return row


# --- Offres --------------------------------------------------------------------------


def check_price(conn: psycopg.Connection, price_cents: int) -> None:
    if price_cents == 0:
        return
    if not PAYMENTS_AVAILABLE:
        raise PriceNotAllowed("Le paiement n'est pas encore ouvert : les offres sont gratuites.")
    values = get_settings(conn)
    if price_cents < values["price_min_cents"]:
        raise PriceNotAllowed("Prix inférieur au minimum fixé par Le Cercle.")
    if values["price_max_cents"] and price_cents > values["price_max_cents"]:
        raise PriceNotAllowed("Prix supérieur au maximum fixé par Le Cercle.")


OFFER_COLUMNS = (
    "id, coach_id, title, title_en, description, description_en, format, duration_minutes, "
    "price_cents, capacity, series_size, series_interval_days, is_active, sort_order"
)


def list_offers(
    conn: psycopg.Connection, coach_id: UUID, *, active_only: bool
) -> list[dict[str, Any]]:
    where = "AND is_active" if active_only else ""
    return conn.execute(
        f"SELECT {OFFER_COLUMNS} FROM coach_offers WHERE coach_id = %s {where} "
        "ORDER BY sort_order, duration_minutes, id",
        (coach_id,),
    ).fetchall()


def get_offer(conn: psycopg.Connection, coach_id: UUID, offer_id: UUID) -> dict[str, Any] | None:
    return conn.execute(
        f"SELECT {OFFER_COLUMNS} FROM coach_offers WHERE id = %s AND coach_id = %s",
        (offer_id, coach_id),
    ).fetchone()


def create_offer(conn: psycopg.Connection, coach_id: UUID, data: OfferIn) -> dict[str, Any]:
    check_price(conn, data.price_cents)
    row = conn.execute(
        f"""
        INSERT INTO coach_offers (coach_id, title, title_en, description, description_en, format,
                                  duration_minutes, price_cents, series_size,
                                  series_interval_days, is_active, sort_order)
        VALUES (%(coach_id)s, %(title)s, %(title_en)s, %(description)s, %(description_en)s,
                %(format)s, %(duration_minutes)s, %(price_cents)s, %(series_size)s,
                %(series_interval_days)s, %(is_active)s, %(sort_order)s)
        RETURNING {OFFER_COLUMNS}
        """,
        {**data.model_dump(), "coach_id": coach_id},
    ).fetchone()
    conn.commit()
    assert row is not None
    return row


def update_offer(
    conn: psycopg.Connection, coach_id: UUID, offer_id: UUID, data: OfferIn
) -> dict[str, Any] | None:
    check_price(conn, data.price_cents)
    row = conn.execute(
        f"""
        UPDATE coach_offers SET title = %(title)s, title_en = %(title_en)s,
               description = %(description)s, description_en = %(description_en)s,
               format = %(format)s, duration_minutes = %(duration_minutes)s,
               price_cents = %(price_cents)s, series_size = %(series_size)s,
               series_interval_days = %(series_interval_days)s, is_active = %(is_active)s,
               sort_order = %(sort_order)s, updated_at = now()
        WHERE id = %(id)s AND coach_id = %(coach_id)s
        RETURNING {OFFER_COLUMNS}
        """,
        {**data.model_dump(), "id": offer_id, "coach_id": coach_id},
    ).fetchone()
    conn.commit()
    return row


def delete_offer(conn: psycopg.Connection, coach_id: UUID, offer_id: UUID) -> str | None:
    """
    Supprime l'offre ; si des réservations s'y rattachent, elle est seulement désactivée (elles
    gardent leur titre et leur durée). Renvoie « deleted », « deactivated » ou None si absente.
    """
    if get_offer(conn, coach_id, offer_id) is None:
        return None
    try:
        with conn.transaction():
            conn.execute("DELETE FROM coach_offers WHERE id = %s", (offer_id,))
    except psycopg.errors.ForeignKeyViolation:
        conn.execute("UPDATE coach_offers SET is_active = false WHERE id = %s", (offer_id,))
        conn.commit()
        return "deactivated"
    conn.commit()
    return "deleted"


# --- Disponibilités ------------------------------------------------------------------


def list_rules(conn: psycopg.Connection, coach_id: UUID) -> list[dict[str, Any]]:
    return conn.execute(
        "SELECT id, weekday, start_time, end_time, valid_from, valid_until "
        "FROM coach_availability_rules WHERE coach_id = %s ORDER BY weekday, start_time, id",
        (coach_id,),
    ).fetchall()


def replace_rules(
    conn: psycopg.Connection, coach_id: UUID, rules: list[AvailabilityRuleIn]
) -> list[dict[str, Any]]:
    """La semaine type est enregistrée d'un bloc : on remplace tout, sans fusion partielle."""
    conn.execute("DELETE FROM coach_availability_rules WHERE coach_id = %s", (coach_id,))
    for rule in rules:
        conn.execute(
            "INSERT INTO coach_availability_rules (coach_id, weekday, start_time, end_time, "
            "valid_from, valid_until) VALUES (%s, %s, %s, %s, %s, %s)",
            (
                coach_id,
                rule.weekday,
                rule.start_time,
                rule.end_time,
                rule.valid_from,
                rule.valid_until,
            ),
        )
    conn.commit()
    return list_rules(conn, coach_id)


def list_exceptions(conn: psycopg.Connection, coach_id: UUID) -> list[dict[str, Any]]:
    return conn.execute(
        "SELECT id, kind, starts_at, ends_at, note FROM coach_availability_exceptions "
        "WHERE coach_id = %s AND ends_at > now() ORDER BY starts_at, id",
        (coach_id,),
    ).fetchall()


def add_exception(conn: psycopg.Connection, coach_id: UUID, data: ExceptionIn) -> dict[str, Any]:
    row = conn.execute(
        "INSERT INTO coach_availability_exceptions (coach_id, kind, starts_at, ends_at, note) "
        "VALUES (%s, %s, %s, %s, %s) RETURNING id, kind, starts_at, ends_at, note",
        (coach_id, data.kind, data.starts_at, data.ends_at, data.note),
    ).fetchone()
    conn.commit()
    assert row is not None
    return row


def delete_exception(conn: psycopg.Connection, coach_id: UUID, exception_id: UUID) -> bool:
    deleted = conn.execute(
        "DELETE FROM coach_availability_exceptions WHERE id = %s AND coach_id = %s RETURNING id",
        (exception_id, coach_id),
    ).fetchone()
    conn.commit()
    return deleted is not None


# --- Créneaux libres -----------------------------------------------------------------

# Une réservation occupe le créneau tant qu'elle est confirmée ou à valider, ou mise de côté
# (autorisation parentale, paiement) et pas encore expirée.
BUSY_CONDITION = """
    (b.status IN ('pending_coach', 'confirmed')
     OR (b.status IN ('awaiting_guardian', 'awaiting_payment') AND b.held_until > now()))
"""


def busy_intervals(
    conn: psycopg.Connection, coach_id: UUID, start: datetime, end: datetime
) -> list[slots.Interval]:
    rows = conn.execute(
        f"""
        SELECT b.starts_at, b.ends_at FROM bookings b
        WHERE b.coach_id = %s AND b.ends_at > %s AND b.starts_at < %s AND {BUSY_CONDITION}
        """,
        (coach_id, start, end),
    ).fetchall()
    return [(row["starts_at"], row["ends_at"]) for row in rows]


def free_windows(
    conn: psycopg.Connection, coach: dict[str, Any], start: datetime, end: datetime
) -> list[slots.Interval]:
    exceptions = conn.execute(
        "SELECT kind, starts_at, ends_at FROM coach_availability_exceptions "
        "WHERE coach_id = %s AND ends_at > %s AND starts_at < %s",
        (coach["id"], start, end),
    ).fetchall()
    return slots.free_windows(
        list_rules(conn, coach["id"]),
        exceptions,
        busy_intervals(conn, coach["id"], start, end),
        ZoneInfo(coach["timezone"]),
        start,
        end,
    )


def offer_slots(
    offer: dict[str, Any],
    coach: dict[str, Any],
    windows: list[slots.Interval],
    values: dict[str, int],
    now: datetime,
    start: datetime,
    end: datetime,
) -> list[datetime]:
    """
    Débuts possibles de l'offre entre `start` et `end` (après le délai de prévenance). Pour une
    série, seul un début dont TOUTES les séances sont libres est proposé.
    """
    duration = timedelta(minutes=offer["duration_minutes"])
    earliest = max(start, now + timedelta(hours=values["min_notice_hours"]))
    starts = slots.slot_starts(
        windows, duration, timedelta(minutes=values["slot_step_minutes"]), earliest
    )
    starts = [moment for moment in starts if moment < end]
    if offer["series_size"] == 1:
        return starts
    tz = ZoneInfo(coach["timezone"])
    return [
        moment
        for moment in starts
        if all(
            slots.is_free(windows, begin, begin + duration)
            for begin in slots.series_starts(
                moment, tz, offer["series_size"], offer["series_interval_days"]
            )
        )
    ]


def horizon(values: dict[str, int], now: datetime) -> datetime:
    return now + timedelta(days=values["booking_horizon_days"])


def coach_slots(
    conn: psycopg.Connection,
    coach: dict[str, Any],
    offer: dict[str, Any],
    start: datetime,
    end: datetime,
    *,
    now: datetime | None = None,
) -> list[datetime]:
    now = now or datetime.now(UTC)
    values = get_settings(conn)
    start = max(start, now)
    end = min(end, horizon(values, now))
    if start >= end:
        return []
    # Une série déborde de la plage demandée : on charge la disponibilité jusqu'à sa dernière séance.
    reach = end + timedelta(days=offer["series_interval_days"] * (offer["series_size"] - 1) + 1)
    # Lue depuis la veille : la grille des créneaux part du début réel de chaque fenêtre libre.
    windows = free_windows(conn, coach, start - timedelta(days=1), reach)
    return offer_slots(offer, coach, windows, values, now, start, end)


def next_slots(
    conn: psycopg.Connection,
    coach: dict[str, Any],
    offers: list[dict[str, Any]],
    *,
    now: datetime | None = None,
) -> datetime | None:
    """Première disponibilité réservable du coach, toutes offres confondues (carte de la liste)."""
    now = now or datetime.now(UTC)
    values = get_settings(conn)
    end = horizon(values, now)
    best: datetime | None = None
    for offer in offers:
        found = coach_slots(conn, coach, offer, now, end, now=now)
        if found and (best is None or found[0] < best):
            best = found[0]
    return best


# --- Lecture publique ----------------------------------------------------------------


def list_public(
    conn: psycopg.Connection, *, role: str | None = None, language: str | None = None
) -> list[dict[str, Any]]:
    """Coachs actifs, par nom (aucune mise en avant : ni badge Cercle ni prix ne changent l'ordre)."""
    conditions = ["c.status = 'active'"]
    params: list[Any] = []
    if role:
        conditions.append("%s = ANY(c.roles)")
        params.append(role)
    if language:
        conditions.append("%s = ANY(c.languages)")
        params.append(language)
    return conn.execute(
        f"{SELECT_COACH} WHERE {' AND '.join(conditions)} ORDER BY lower(c.display_name), c.id",
        params,
    ).fetchall()
