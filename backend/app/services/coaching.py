"""
Coaching : réglages, coachs, offres, agenda et calendrier public (docs/coaching.md).

Les réservations, paiements et remboursements sont dans `coaching_bookings.py`, Stripe dans
`coaching_stripe.py`. Les règles de calcul (montants, créneaux, fuseaux) sont des fonctions pures
dans `coaching_rules.py`.

Chaque fonction qui écrit valide elle-même sa transaction (`conn.commit()`), comme le reste du
dépôt ; une erreur métier lève `CoachingError` (message affichable, code machine pour le front).
"""

from collections.abc import Iterable, Mapping, Sequence
from datetime import UTC, date, datetime, timedelta
from typing import Any
from uuid import UUID
from zoneinfo import ZoneInfo

import psycopg
from psycopg.types.json import Jsonb

from app.services import coaching_audit
from app.services.coaching_rules import (
    CELL_MINUTES,
    DAY_MINUTES,
    PAID_STATUSES,
    PENDING_STATUSES,
    SLOT_MAX_MINUTE,
    SLOT_MIN_MINUTE,
    Availability,
    BusyBooking,
    Window,
    booking_fits,
    calendar_cells,
    monday_of,
    normalize_ranges,
    utc_to_local,
    valid_starts,
    week_bounds,
    zone,
)

COACH_STATUSES = ("draft", "pending", "active", "suspended")
COACH_ROLES = ("top", "jungle", "mid", "adc", "support")
SESSION_TYPES = ("individual", "duo", "team", "coach_training")
# Nombre maximal de participants par type de séance (payeur compris).
SESSION_TYPE_MAX = {"individual": 1, "duo": 2, "team": 10, "coach_training": 1}
MAX_OFFERS = 8
MAX_REFERENCES = 12
MAX_METHOD_STEPS = 8
# Recherche du prochain créneau : par tranches, jusqu'à l'horizon de réservation.
NEXT_SLOT_CHUNK_DAYS = 14
# Copie d'une semaine : 12 semaines cibles au plus par copie, jamais au-delà d'un an.
MAX_COPY_WEEKS = 12
MAX_PLANNING_DAYS = 366
# Résumé des semaines préparées affiché au coach (navigation).
PLANNED_WEEKS_SHOWN = 26

COACH_FIELDS = (
    "id, user_id, slug, status, display_name, tagline, bio, roles, languages, specialties, "
    "audience, players_coached, prerequisites, links, location, timezone, buffer_minutes, "
    "photo_url, banner_url, siret, discord_private, visio_url, member_badge, stripe_account_id, "
    "charges_enabled, payouts_enabled, details_submitted, requirements_due, created_at, updated_at"
)
# Photo Discord du compte du coach (resynchronisée à chaque connexion) : photo par défaut tant
# que le coach n'en a pas choisi une (`photo_url`).
COACH_COLUMNS = (
    f"{COACH_FIELDS}, "
    "(SELECT u.avatar_url FROM users u WHERE u.id = coaches.user_id) AS account_avatar"
)
SETTINGS_FIELDS = (
    "commission_bps",
    "min_price_cents",
    "max_price_cents",
    "booking_horizon_days",
    "min_notice_hours",
    "refund_deadline_hours",
    "hold_minutes",
    "parent_hold_hours",
    "max_upcoming_per_student",
)
PROFILE_FIELDS = (
    "display_name",
    "tagline",
    "bio",
    "roles",
    "languages",
    "specialties",
    "audience",
    "players_coached",
    "prerequisites",
    "links",
    "location",
    "timezone",
    "buffer_minutes",
    "photo_url",
    "banner_url",
    "siret",
    "discord_private",
    "visio_url",
)

JSON_FIELDS = ("links",)

# Une séance « bloquante » : payée, ou en attente avec une garde encore valable (une garde
# dépassée que la tâche périodique n'a pas encore expirée ne bloque plus rien).
BLOCKING_SQL = (
    "(b.status IN ('confirmed', 'completed', 'no_show_student', 'no_show_coach') "
    "OR (b.status IN ('pending_payment', 'pending_parent') AND b.hold_expires_at > %(now)s))"
)


class CoachingError(Exception):
    """Refus métier : `message` s'affiche tel quel, `code` sert au front, `status` au HTTP."""

    def __init__(
        self,
        message: str,
        *,
        code: str = "invalid",
        status: int = 422,
        details: Any = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.code = code
        self.status = status
        self.details = details


def utcnow() -> datetime:
    return datetime.now(UTC)


# --- Réglages ------------------------------------------------------------------------------


def get_settings(conn: psycopg.Connection) -> dict[str, Any]:
    """La ligne unique des réglages (créée avec les valeurs par défaut au premier appel)."""
    row = conn.execute(
        f"SELECT {', '.join(SETTINGS_FIELDS)}, updated_at FROM coaching_settings"
    ).fetchone()
    if row is None:
        conn.execute("INSERT INTO coaching_settings DEFAULT VALUES ON CONFLICT DO NOTHING")
        conn.commit()
        row = conn.execute(
            f"SELECT {', '.join(SETTINGS_FIELDS)}, updated_at FROM coaching_settings"
        ).fetchone()
    assert row is not None
    return row


def update_settings(
    conn: psycopg.Connection, actor: Mapping[str, Any], values: Mapping[str, Any]
) -> dict[str, Any]:
    before = get_settings(conn)
    if values.get("max_price_cents") is not None and values["max_price_cents"] < values.get(
        "min_price_cents", before["min_price_cents"]
    ):
        raise CoachingError("Le prix maximum doit être supérieur au prix minimum.")
    fields = [field for field in SETTINGS_FIELDS if field in values]
    assignments = ", ".join(f"{field} = %({field})s" for field in fields)
    conn.execute(
        f"UPDATE coaching_settings SET {assignments}, updated_by = %(actor)s, updated_at = now()",
        {**{field: values[field] for field in fields}, "actor": actor["id"]},
    )
    after = get_settings(conn)
    changed = {f: after[f] for f in SETTINGS_FIELDS if after[f] != before[f]}
    if changed:
        coaching_audit.record(
            conn,
            actor,
            "settings.update",
            "settings",
            before={f: before[f] for f in changed},
            after=changed,
        )
    conn.commit()
    return after


# --- Coachs --------------------------------------------------------------------------------


def get_coach(conn: psycopg.Connection, coach_id: UUID | str) -> dict[str, Any] | None:
    return conn.execute(
        f"SELECT {COACH_COLUMNS} FROM coaches WHERE id = %s", (coach_id,)
    ).fetchone()


def get_by_slug(conn: psycopg.Connection, slug: str) -> dict[str, Any] | None:
    return conn.execute(f"SELECT {COACH_COLUMNS} FROM coaches WHERE slug = %s", (slug,)).fetchone()


def get_by_user(conn: psycopg.Connection, user_id: UUID | str) -> dict[str, Any] | None:
    return conn.execute(
        f"SELECT {COACH_COLUMNS} FROM coaches WHERE user_id = %s", (user_id,)
    ).fetchone()


def get_by_account(conn: psycopg.Connection, account: str) -> dict[str, Any] | None:
    return conn.execute(
        f"SELECT {COACH_COLUMNS} FROM coaches WHERE stripe_account_id = %s", (account,)
    ).fetchone()


def is_bookable(coach: Mapping[str, Any]) -> bool:
    """Coach actif, prêt à encaisser (Stripe) et SIRET renseigné (cahier, section 7.3)."""
    return bool(coach["status"] == "active" and coach["charges_enabled"] and coach["siret"])


def photo_of(coach: Mapping[str, Any]) -> str | None:
    """Photo affichée : celle choisie par le coach, sinon sa photo Discord."""
    return coach["photo_url"] or coach.get("account_avatar")


def readiness(conn: psycopg.Connection, coach: Mapping[str, Any]) -> list[str]:
    """Ce qu'il manque au coach pour être réservable (bandeau de son espace)."""
    missing: list[str] = []
    if not coach["display_name"] or not coach["bio"] or not photo_of(coach):
        missing.append("profile")
    if not coach["siret"]:
        missing.append("siret")
    if not coach["stripe_account_id"] or not coach["details_submitted"]:
        missing.append("stripe")
    elif not coach["charges_enabled"]:
        missing.append("stripe_review")
    if not coach["discord_private"] and not coach["visio_url"]:
        missing.append("contact")
    offers = conn.execute(
        "SELECT count(*) AS n FROM coach_offers WHERE coach_id = %s AND active", (coach["id"],)
    ).fetchone()
    if not offers or offers["n"] == 0:
        missing.append("offers")
    slots = conn.execute(
        "SELECT count(*) AS n FROM coach_slots WHERE coach_id = %s AND date_local >= %s",
        (coach["id"], local_today(coach)),
    ).fetchone()
    if not slots or slots["n"] == 0:
        missing.append("availability")
    return missing


def search_users(conn: psycopg.Connection, query: str) -> list[dict[str, Any]]:
    """Comptes du site par pseudo (création d'un coach)."""
    escaped = query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return conn.execute(
        """
        SELECT u.id, u.display_name, u.avatar_url, u.discord_id,
               EXISTS (SELECT 1 FROM coaches c WHERE c.user_id = u.id) AS is_coach
        FROM users u
        WHERE u.display_name ILIKE %s
        ORDER BY lower(u.display_name) LIMIT 20
        """,
        (f"%{escaped}%",),
    ).fetchall()


def create_coach(
    conn: psycopg.Connection,
    actor: Mapping[str, Any],
    *,
    user_id: UUID,
    slug: str,
    display_name: str | None,
) -> dict[str, Any]:
    user = conn.execute("SELECT id, display_name FROM users WHERE id = %s", (user_id,)).fetchone()
    if user is None:
        raise CoachingError("Compte introuvable.", code="user_not_found", status=404)
    if get_by_user(conn, user_id):
        raise CoachingError(
            "Ce compte a déjà un profil de coach.", code="already_coach", status=409
        )
    if get_by_slug(conn, slug):
        raise CoachingError("Cette adresse est déjà prise.", code="slug_taken", status=409)
    row = conn.execute(
        f"""
        INSERT INTO coaches (user_id, slug, display_name) VALUES (%s, %s, %s)
        RETURNING {COACH_COLUMNS}
        """,
        (user_id, slug, (display_name or user["display_name"])[:64]),
    ).fetchone()
    assert row is not None
    coaching_audit.record(
        conn,
        actor,
        "coach.create",
        "coach",
        row["id"],
        after={"slug": slug, "user": user["display_name"], "display_name": row["display_name"]},
    )
    conn.commit()
    return row


def update_profile(
    conn: psycopg.Connection, coach_id: UUID, values: Mapping[str, Any]
) -> dict[str, Any]:
    fields = [field for field in PROFILE_FIELDS if field in values]
    if not fields:
        coach = get_coach(conn, coach_id)
        assert coach is not None
        return coach
    assignments = ", ".join(f"{field} = %({field})s" for field in fields)
    row = conn.execute(
        f"UPDATE coaches SET {assignments}, updated_at = now() WHERE id = %(id)s "
        f"RETURNING {COACH_COLUMNS}",
        {
            **{
                field: Jsonb(values[field]) if field in JSON_FIELDS else values[field]
                for field in fields
            },
            "id": coach_id,
        },
    ).fetchone()
    assert row is not None
    conn.commit()
    return row


def submit_for_review(conn: psycopg.Connection, coach: Mapping[str, Any]) -> dict[str, Any]:
    """Brouillon → en attente de validation (le coach ne peut jamais se valider lui-même)."""
    if coach["status"] != "draft":
        raise CoachingError("Ton profil n'est plus un brouillon.", code="not_draft", status=409)
    missing = [item for item in readiness(conn, coach) if item not in ("stripe", "stripe_review")]
    if missing:
        raise CoachingError(
            "Complète ton profil avant de demander la validation.", code="incomplete"
        )
    row = conn.execute(
        f"UPDATE coaches SET status = 'pending', updated_at = now() WHERE id = %s "
        f"RETURNING {COACH_COLUMNS}",
        (coach["id"],),
    ).fetchone()
    assert row is not None
    conn.commit()
    return row


def set_status(
    conn: psycopg.Connection,
    actor: Mapping[str, Any],
    coach_id: UUID,
    status: str,
    reason: str | None,
) -> dict[str, Any]:
    coach = get_coach(conn, coach_id)
    if coach is None:
        raise CoachingError("Coach introuvable.", status=404)
    if status not in COACH_STATUSES:
        raise CoachingError("Statut inconnu.")
    row = conn.execute(
        f"UPDATE coaches SET status = %s, updated_at = now() WHERE id = %s RETURNING {COACH_COLUMNS}",
        (status, coach_id),
    ).fetchone()
    assert row is not None
    coaching_audit.record(
        conn,
        actor,
        "coach.status",
        "coach",
        coach_id,
        before={"status": coach["status"]},
        after={"status": status, "motif": reason},
    )
    conn.commit()
    return row


def set_badge(
    conn: psycopg.Connection, actor: Mapping[str, Any], coach_id: UUID, member_badge: bool
) -> dict[str, Any]:
    coach = get_coach(conn, coach_id)
    if coach is None:
        raise CoachingError("Coach introuvable.", status=404)
    row = conn.execute(
        f"UPDATE coaches SET member_badge = %s, updated_at = now() WHERE id = %s "
        f"RETURNING {COACH_COLUMNS}",
        (member_badge, coach_id),
    ).fetchone()
    assert row is not None
    coaching_audit.record(
        conn,
        actor,
        "coach.badge",
        "coach",
        coach_id,
        before={"member_badge": coach["member_badge"]},
        after={"member_badge": member_badge},
    )
    conn.commit()
    return row


def set_slug(
    conn: psycopg.Connection, actor: Mapping[str, Any], coach_id: UUID, slug: str
) -> dict[str, Any]:
    coach = get_coach(conn, coach_id)
    if coach is None:
        raise CoachingError("Coach introuvable.", status=404)
    other = get_by_slug(conn, slug)
    if other and other["id"] != coach_id:
        raise CoachingError("Cette adresse est déjà prise.", code="slug_taken", status=409)
    row = conn.execute(
        f"UPDATE coaches SET slug = %s, updated_at = now() WHERE id = %s RETURNING {COACH_COLUMNS}",
        (slug, coach_id),
    ).fetchone()
    assert row is not None
    coaching_audit.record(
        conn,
        actor,
        "coach.slug",
        "coach",
        coach_id,
        before={"slug": coach["slug"]},
        after={"slug": slug},
    )
    conn.commit()
    return row


def list_coaches_admin(conn: psycopg.Connection) -> list[dict[str, Any]]:
    return conn.execute(
        f"""
        SELECT {", ".join("c." + col.strip() for col in COACH_FIELDS.split(","))},
               u.avatar_url AS account_avatar,
               u.display_name AS user_name, u.avatar_url AS user_avatar,
               (SELECT count(*) FROM bookings b WHERE b.coach_id = c.id
                  AND b.status = 'confirmed' AND b.starts_at > now()) AS upcoming_count,
               (SELECT count(*) FROM bookings b WHERE b.coach_id = c.id
                  AND b.status = 'cancelled_coach') AS coach_cancellations,
               (SELECT count(*) FROM coach_offers o WHERE o.coach_id = c.id AND o.active)
                  AS active_offers,
               (SELECT count(*) FROM coach_references r WHERE r.coach_id = c.id
                  AND r.verified_at IS NULL) AS unverified_references
        FROM coaches c JOIN users u ON u.id = c.user_id
        ORDER BY lower(c.display_name), c.id
        """
    ).fetchall()


# --- Références et méthode -----------------------------------------------------------------

REFERENCE_FIELDS = ("team_or_org", "role", "period", "result", "url")


def list_references(
    conn: psycopg.Connection, coach_id: UUID, *, verified_only: bool = False
) -> list[dict[str, Any]]:
    where = "coach_id = %s" + (" AND verified_at IS NOT NULL" if verified_only else "")
    return conn.execute(
        f"""
        SELECT id, team_or_org, role, period, result, url, verified_at, position
        FROM coach_references WHERE {where} ORDER BY position, id
        """,
        (coach_id,),
    ).fetchall()


def replace_references(
    conn: psycopg.Connection, coach_id: UUID, references: Sequence[Mapping[str, Any]]
) -> list[dict[str, Any]]:
    """
    Remplace la liste. Une référence inchangée garde sa vérification ; toute modification la
    remet à zéro (l'administration doit revérifier).
    """
    if len(references) > MAX_REFERENCES:
        raise CoachingError(f"{MAX_REFERENCES} références au plus.")
    existing = {
        str(row["id"]): row
        for row in conn.execute(
            "SELECT id, team_or_org, role, period, result, url, verified_by, verified_at "
            "FROM coach_references WHERE coach_id = %s",
            (coach_id,),
        ).fetchall()
    }
    kept: set[str] = set()
    for position, ref in enumerate(references):
        ref_id = str(ref.get("id") or "")
        old = existing.get(ref_id)
        if old is not None:
            kept.add(ref_id)
            same = all((old[f] or None) == (ref.get(f) or None) for f in REFERENCE_FIELDS)
            conn.execute(
                """
                UPDATE coach_references
                SET team_or_org = %(team_or_org)s, role = %(role)s, period = %(period)s,
                    result = %(result)s, url = %(url)s, position = %(position)s,
                    verified_by = CASE WHEN %(same)s THEN verified_by END,
                    verified_at = CASE WHEN %(same)s THEN verified_at END
                WHERE id = %(id)s
                """,
                {
                    **{f: ref.get(f) for f in REFERENCE_FIELDS},
                    "position": position,
                    "same": same,
                    "id": ref_id,
                },
            )
        else:
            conn.execute(
                """
                INSERT INTO coach_references (coach_id, team_or_org, role, period, result, url,
                                              position)
                VALUES (%(coach_id)s, %(team_or_org)s, %(role)s, %(period)s, %(result)s, %(url)s,
                        %(position)s)
                """,
                {
                    **{f: ref.get(f) for f in REFERENCE_FIELDS},
                    "position": position,
                    "coach_id": coach_id,
                },
            )
    removed = [ref_id for ref_id in existing if ref_id not in kept]
    if removed:
        conn.execute("DELETE FROM coach_references WHERE id = ANY(%s)", (removed,))
    conn.commit()
    return list_references(conn, coach_id)


def verify_reference(
    conn: psycopg.Connection,
    actor: Mapping[str, Any],
    coach_id: UUID,
    reference_id: UUID,
    verified: bool,
) -> None:
    ref = conn.execute(
        "SELECT id, team_or_org, verified_at FROM coach_references WHERE id = %s AND coach_id = %s",
        (reference_id, coach_id),
    ).fetchone()
    if ref is None:
        raise CoachingError("Référence introuvable.", status=404)
    conn.execute(
        "UPDATE coach_references SET verified_by = %s, verified_at = %s WHERE id = %s",
        (actor["id"] if verified else None, utcnow() if verified else None, reference_id),
    )
    coaching_audit.record(
        conn,
        actor,
        "reference.verify" if verified else "reference.unverify",
        "coach_reference",
        reference_id,
        after={"coach_id": coach_id, "reference": ref["team_or_org"]},
    )
    conn.commit()


def list_method_steps(conn: psycopg.Connection, coach_id: UUID) -> list[dict[str, Any]]:
    return conn.execute(
        "SELECT id, position, title, body FROM coach_method_steps WHERE coach_id = %s "
        "ORDER BY position, id",
        (coach_id,),
    ).fetchall()


def replace_method_steps(
    conn: psycopg.Connection, coach_id: UUID, steps: Sequence[Mapping[str, Any]]
) -> list[dict[str, Any]]:
    if len(steps) > MAX_METHOD_STEPS:
        raise CoachingError(f"{MAX_METHOD_STEPS} étapes au plus.")
    conn.execute("DELETE FROM coach_method_steps WHERE coach_id = %s", (coach_id,))
    for position, step in enumerate(steps):
        conn.execute(
            "INSERT INTO coach_method_steps (coach_id, position, title, body) VALUES (%s, %s, %s, %s)",
            (coach_id, position, step["title"], step.get("body")),
        )
    conn.commit()
    return list_method_steps(conn, coach_id)


# --- Offres --------------------------------------------------------------------------------

OFFER_COLUMNS = (
    "id, coach_id, title, description, duration_minutes, price_cents, session_type, "
    "max_participants, active, position"
)
OFFER_FIELDS = (
    "title",
    "description",
    "duration_minutes",
    "price_cents",
    "session_type",
    "max_participants",
    "active",
    "position",
)


def list_offers(
    conn: psycopg.Connection, coach_id: UUID, *, active_only: bool = False
) -> list[dict[str, Any]]:
    where = "coach_id = %s" + (" AND active" if active_only else "")
    return conn.execute(
        f"SELECT {OFFER_COLUMNS} FROM coach_offers WHERE {where} ORDER BY position, price_cents, id",
        (coach_id,),
    ).fetchall()


def get_offer(conn: psycopg.Connection, offer_id: UUID | str) -> dict[str, Any] | None:
    return conn.execute(
        f"SELECT {OFFER_COLUMNS} FROM coach_offers WHERE id = %s", (offer_id,)
    ).fetchone()


def check_price(settings: Mapping[str, Any], price_cents: int) -> None:
    if price_cents < settings["min_price_cents"]:
        raise CoachingError(
            f"Prix minimum : {settings['min_price_cents'] / 100:.2f} €.".replace(".", ","),
            code="price_too_low",
        )
    if settings["max_price_cents"] is not None and price_cents > settings["max_price_cents"]:
        raise CoachingError(
            f"Prix maximum : {settings['max_price_cents'] / 100:.2f} €.".replace(".", ","),
            code="price_too_high",
        )


def _check_offer(settings: Mapping[str, Any], values: Mapping[str, Any]) -> None:
    check_price(settings, values["price_cents"])
    limit = SESSION_TYPE_MAX[values["session_type"]]
    if values["max_participants"] > limit:
        raise CoachingError(f"{limit} participant(s) au plus pour ce type de séance.")
    if values["session_type"] == "duo" and values["max_participants"] != 2:
        raise CoachingError("Une séance en duo réunit exactement 2 participants.")


def create_offer(
    conn: psycopg.Connection, coach_id: UUID, values: Mapping[str, Any]
) -> dict[str, Any]:
    count = conn.execute(
        "SELECT count(*) AS n FROM coach_offers WHERE coach_id = %s", (coach_id,)
    ).fetchone()
    if count and count["n"] >= MAX_OFFERS:
        raise CoachingError(f"{MAX_OFFERS} offres au plus.")
    _check_offer(get_settings(conn), values)
    row = conn.execute(
        f"""
        INSERT INTO coach_offers (coach_id, {", ".join(OFFER_FIELDS)})
        VALUES (%(coach_id)s, {", ".join(f"%({f})s" for f in OFFER_FIELDS)})
        RETURNING {OFFER_COLUMNS}
        """,
        {**{f: values[f] for f in OFFER_FIELDS}, "coach_id": coach_id},
    ).fetchone()
    assert row is not None
    conn.commit()
    return row


def update_offer(
    conn: psycopg.Connection, coach_id: UUID, offer_id: UUID, values: Mapping[str, Any]
) -> dict[str, Any]:
    """
    Le prix d'une offre peut changer à tout moment : les séances déjà réservées ont copié le
    leur et ne sont jamais touchées (cahier, section 5.3).
    """
    offer = get_offer(conn, offer_id)
    if offer is None or offer["coach_id"] != coach_id:
        raise CoachingError("Offre introuvable.", status=404)
    _check_offer(get_settings(conn), values)
    row = conn.execute(
        f"""
        UPDATE coach_offers SET {", ".join(f"{f} = %({f})s" for f in OFFER_FIELDS)},
               updated_at = now()
        WHERE id = %(id)s RETURNING {OFFER_COLUMNS}
        """,
        {**{f: values[f] for f in OFFER_FIELDS}, "id": offer_id},
    ).fetchone()
    assert row is not None
    conn.commit()
    return row


def delete_offer(conn: psycopg.Connection, coach_id: UUID, offer_id: UUID) -> bool:
    """Supprime l'offre, ou la désactive si des séances y sont rattachées. Vrai si supprimée."""
    offer = get_offer(conn, offer_id)
    if offer is None or offer["coach_id"] != coach_id:
        raise CoachingError("Offre introuvable.", status=404)
    used = conn.execute(
        "SELECT 1 FROM bookings WHERE offer_id = %s LIMIT 1", (offer_id,)
    ).fetchone()
    if used:
        conn.execute(
            "UPDATE coach_offers SET active = false, updated_at = now() WHERE id = %s", (offer_id,)
        )
        conn.commit()
        return False
    conn.execute("DELETE FROM coach_offers WHERE id = %s", (offer_id,))
    conn.commit()
    return True


# --- Agenda --------------------------------------------------------------------------------


def local_today(coach: Mapping[str, Any], now: datetime | None = None) -> date:
    """Date du jour dans le fuseau du coach."""
    return (now or utcnow()).astimezone(zone(coach["timezone"])).date()


def list_slots(
    conn: psycopg.Connection, coach_id: UUID, since: date, until: date | None = None
) -> list[dict[str, Any]]:
    """Plages datées du coach, de `since` (compris) à `until` (exclu, sans limite si None)."""
    return conn.execute(
        "SELECT date_local, start_local, end_local FROM coach_slots "
        "WHERE coach_id = %s AND date_local >= %s AND date_local < %s "
        "ORDER BY date_local, start_local",
        (coach_id, since, until or date.max),
    ).fetchall()


def load_availability(
    conn: psycopg.Connection, coach: Mapping[str, Any], now: datetime | None = None
) -> Availability:
    """Agenda du coach (plages passées ignorées : elles ne servent plus)."""
    since = local_today(coach, now) - timedelta(days=2)
    return Availability.from_rows(coach["timezone"], list_slots(conn, coach["id"], since))


def planned_weeks(
    conn: psycopg.Connection, coach: Mapping[str, Any], now: datetime | None = None
) -> list[dict[str, Any]]:
    """Semaines à venir déjà préparées : lundi et minutes ouvertes (navigation du coach)."""
    today = local_today(coach, now)
    return conn.execute(
        "SELECT date_trunc('week', date_local)::date AS week, "
        "sum(end_local - start_local)::int AS minutes FROM coach_slots "
        "WHERE coach_id = %s AND date_local >= %s GROUP BY 1 ORDER BY 1 LIMIT %s",
        (coach["id"], monday_of(today), PLANNED_WEEKS_SHOWN),
    ).fetchall()


def future_confirmed(
    conn: psycopg.Connection, coach_id: UUID, now: datetime | None = None
) -> list[dict[str, Any]]:
    return conn.execute(
        "SELECT id, starts_at, ends_at FROM bookings WHERE coach_id = %s AND status = 'confirmed' "
        "AND ends_at > %s ORDER BY starts_at",
        (coach_id, now or utcnow()),
    ).fetchall()


def _conflicts(
    availability: Availability, bookings: Iterable[Mapping[str, Any]]
) -> list[dict[str, Any]]:
    return [
        {"id": b["id"], "starts_at": b["starts_at"], "ends_at": b["ends_at"]}
        for b in bookings
        if not booking_fits(availability, b["starts_at"], b["ends_at"])
    ]


def _raise_conflicts(conflicts: list[dict[str, Any]]) -> None:
    if conflicts:
        raise CoachingError(
            "Une séance confirmée tombe dans cette période : annule-la d'abord.",
            code="confirmed_booking_conflict",
            status=409,
            details=conflicts,
        )


def _local_range(booking: Mapping[str, Any], tz: ZoneInfo) -> tuple[date, int, int]:
    """(date locale, début, fin) d'une séance dans le fuseau du coach, coupée à minuit."""
    day, start = utc_to_local(booking["starts_at"], tz)
    end_day, end = utc_to_local(booking["ends_at"], tz)
    if end_day != day:
        end = DAY_MINUTES
    return day, start, end


def _validate_week(
    monday: date, slots: Iterable[Mapping[str, Any]]
) -> dict[date, list[tuple[int, int]]]:
    by_day: dict[date, list[tuple[int, int]]] = {}
    for slot in slots:
        day, start, end = slot["date_local"], slot["start_local"], slot["end_local"]
        if not monday <= day < monday + timedelta(days=7):
            raise CoachingError("Une plage sort de la semaine choisie.")
        if start % CELL_MINUTES or end % CELL_MINUTES:
            raise CoachingError("Les plages se calent sur des demi-heures.")
        if not (SLOT_MIN_MINUTE <= start < end <= SLOT_MAX_MINUTE):
            raise CoachingError("Les plages vont de 06:00 à 24:00.")
        by_day.setdefault(day, []).append((start, end))
    return {day: normalize_ranges(ranges) for day, ranges in by_day.items()}


def _write_weeks(
    conn: psycopg.Connection,
    coach: Mapping[str, Any],
    weeks: Mapping[date, Mapping[date, list[tuple[int, int]]]],
    now: datetime,
) -> None:
    """
    Remplace les jours à venir (aujourd'hui compris) de chaque semaine `weeks[lundi]`. Les jours
    passés ne bougent jamais. Refusé si une séance confirmée ne tiendrait plus dans l'agenda.
    """
    today = local_today(coach, now)
    conn.execute("SELECT id FROM coaches WHERE id = %s FOR UPDATE", (coach["id"],))
    current = load_availability(conn, coach, now)
    replaced = [(max(monday, today), monday + timedelta(days=7)) for monday in weeks]
    replaced = [(first, end) for first, end in replaced if first < end]
    kept = [
        slot for slot in current.slots if not any(first <= slot[0] < end for first, end in replaced)
    ]
    rows = [
        (day, start, end)
        for days in weeks.values()
        for day, ranges in sorted(days.items())
        if day >= today
        for start, end in ranges
    ]
    candidate = Availability(tz=current.tz, slots=(*kept, *rows))
    _raise_conflicts(_conflicts(candidate, future_confirmed(conn, coach["id"], now)))
    for first, end in replaced:
        conn.execute(
            "DELETE FROM coach_slots WHERE coach_id = %s AND date_local >= %s AND date_local < %s",
            (coach["id"], first, end),
        )
    for day, start, end in rows:
        conn.execute(
            "INSERT INTO coach_slots (coach_id, date_local, start_local, end_local) "
            "VALUES (%s, %s, %s, %s)",
            (coach["id"], day, start, end),
        )
    conn.commit()


def replace_week(
    conn: psycopg.Connection,
    coach: Mapping[str, Any],
    monday: date,
    slots: Sequence[Mapping[str, Any]],
    now: datetime | None = None,
) -> None:
    """Enregistre les plages d'une semaine (les jours passés restent tels quels)."""
    now = now or utcnow()
    monday = monday_of(monday)
    if monday > local_today(coach, now) + timedelta(days=MAX_PLANNING_DAYS):
        raise CoachingError("Une semaine dans l'année à venir au plus.")
    _write_weeks(conn, coach, {monday: _validate_week(monday, slots)}, now)


def copy_week(
    conn: psycopg.Connection,
    coach: Mapping[str, Any],
    source: date,
    targets: Sequence[date],
    now: datetime | None = None,
) -> int:
    """
    Copie les plages de la semaine `source` (jour par jour) vers chaque semaine cible, qu'elles
    remplacent. Les séances confirmées d'une semaine cible restent ouvertes : la copie ne les
    met jamais en conflit. Renvoie le nombre de semaines copiées.
    """
    now = now or utcnow()
    source = monday_of(source)
    today = local_today(coach, now)
    weeks = sorted({monday_of(target) for target in targets} - {source})
    if not weeks:
        raise CoachingError("Choisis au moins une autre semaine.")
    if len(weeks) > MAX_COPY_WEEKS:
        raise CoachingError(f"{MAX_COPY_WEEKS} semaines au plus par copie.")
    if weeks[0] < monday_of(today):
        raise CoachingError("Une semaine passée ne se modifie plus.")
    if weeks[-1] > today + timedelta(days=MAX_PLANNING_DAYS):
        raise CoachingError("Une semaine dans l'année à venir au plus.")
    pattern: dict[int, list[tuple[int, int]]] = {}
    for row in list_slots(conn, coach["id"], source, source + timedelta(days=7)):
        pattern.setdefault(row["date_local"].weekday(), []).append(
            (row["start_local"], row["end_local"])
        )
    tz = zone(coach["timezone"])
    confirmed = [_local_range(b, tz) for b in future_confirmed(conn, coach["id"], now)]
    planned: dict[date, dict[date, list[tuple[int, int]]]] = {}
    for monday in weeks:
        days: dict[date, list[tuple[int, int]]] = {}
        for offset in range(7):
            day = monday + timedelta(days=offset)
            ranges = list(pattern.get(offset, ()))
            ranges += [
                (max(start, SLOT_MIN_MINUTE), end)
                for when, start, end in confirmed
                if when == day and end > SLOT_MIN_MINUTE
            ]
            if ranges:
                days[day] = normalize_ranges(ranges)
        planned[monday] = days
    _write_weeks(conn, coach, planned, now)
    return len(weeks)


def week_sessions(
    conn: psycopg.Connection, coach: Mapping[str, Any], monday: date, now: datetime | None = None
) -> list[dict[str, Any]]:
    """
    Séances qui bloquent l'agenda pendant la semaine, en heure locale du coach (grille
    d'édition). `locked` : séance confirmée à venir, sa plage ne peut pas être fermée.
    Jamais l'identité de l'élève.
    """
    now = now or utcnow()
    tz = zone(coach["timezone"])
    start, end = week_bounds(monday_of(monday), tz)
    rows = conn.execute(
        f"SELECT b.id, b.starts_at, b.ends_at, b.status FROM bookings b "
        f"WHERE b.coach_id = %(coach)s AND {BLOCKING_SQL} "
        f"AND b.starts_at < %(end)s AND b.ends_at > %(start)s ORDER BY b.starts_at",
        {"coach": coach["id"], "now": now, "start": start, "end": end},
    ).fetchall()
    sessions = []
    for row in rows:
        day, start_local, end_local = _local_range(row, tz)
        sessions.append(
            {
                "booking_id": row["id"],
                "date_local": day,
                "start_local": start_local,
                "end_local": end_local,
                "state": "booked" if row["status"] in PAID_STATUSES else "holding",
                "locked": row["status"] == "confirmed" and row["ends_at"] > now,
            }
        )
    return sessions


# --- Calendrier et créneaux ----------------------------------------------------------------


def busy_bookings(
    conn: psycopg.Connection,
    coach_id: UUID,
    start: datetime,
    end: datetime,
    *,
    now: datetime,
    viewer_id: UUID | str | None = None,
    exclude_booking: UUID | str | None = None,
) -> list[BusyBooking]:
    rows = conn.execute(
        f"""
        SELECT b.id, b.starts_at, b.ends_at, b.blocked_until, b.status, b.student_id
        FROM bookings b
        WHERE b.coach_id = %(coach)s AND {BLOCKING_SQL}
          AND b.starts_at < %(end)s AND b.blocked_until > %(start)s
          AND (%(exclude)s::uuid IS NULL OR b.id <> %(exclude)s::uuid)
        """,
        {"coach": coach_id, "now": now, "start": start, "end": end, "exclude": exclude_booking},
    ).fetchall()
    return [
        BusyBooking(
            starts_at=row["starts_at"],
            ends_at=row["ends_at"],
            blocked_until=row["blocked_until"],
            status=row["status"],
            mine=viewer_id is not None and str(row["student_id"]) == str(viewer_id),
        )
        for row in rows
    ]


def booking_window(settings: Mapping[str, Any], now: datetime) -> Window:
    return Window.build(now, settings["min_notice_hours"], settings["booking_horizon_days"])


def calendar(
    conn: psycopg.Connection,
    coach: Mapping[str, Any],
    *,
    monday: date,
    viewer_tz: str | None,
    offer: Mapping[str, Any] | None,
    viewer_id: UUID | str | None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """
    Calendrier d'une semaine (lundi à lundi dans le fuseau de l'élève) : état de chaque cellule
    de 30 min non fermée, et départs possibles pour l'offre choisie. Jamais d'identité.
    """
    now = now or utcnow()
    settings = get_settings(conn)
    tz = zone(viewer_tz or coach["timezone"])
    start, end = week_bounds(monday_of(monday), tz)
    availability = load_availability(conn, coach, now)
    window = booking_window(settings, now)
    margin = timedelta(hours=10)
    busy = busy_bookings(
        conn, coach["id"], start - margin, end + margin, now=now, viewer_id=viewer_id
    )
    cells = calendar_cells(availability, start, end, busy, window)
    starts: list[datetime] = []
    if offer is not None and is_bookable(coach):
        starts = valid_starts(
            availability,
            start,
            end,
            offer["duration_minutes"],
            coach["buffer_minutes"],
            [(b.starts_at, b.blocked_until) for b in busy],
            window,
        )
    return {
        "range_start": start,
        "range_end": end,
        "timezone": str(tz.key),
        "coach_timezone": coach["timezone"],
        "earliest": window.earliest,
        "latest": window.latest,
        "cells": [{"start": cell, "state": state} for cell, state in cells],
        "starts": starts,
        "bookable": is_bookable(coach),
    }


def next_slot(
    conn: psycopg.Connection,
    coach: Mapping[str, Any],
    *,
    duration_minutes: int,
    now: datetime | None = None,
) -> datetime | None:
    """Premier départ réservable pour une offre de cette durée, dans l'horizon de réservation."""
    now = now or utcnow()
    settings = get_settings(conn)
    window = booking_window(settings, now)
    availability = load_availability(conn, coach, now)
    if not availability.slots:
        return None
    cursor = window.earliest
    while cursor <= window.latest:
        chunk_end = min(
            cursor + timedelta(days=NEXT_SLOT_CHUNK_DAYS), window.latest + timedelta(minutes=1)
        )
        busy = busy_bookings(conn, coach["id"], cursor, chunk_end + timedelta(hours=10), now=now)
        starts = valid_starts(
            availability,
            cursor,
            chunk_end,
            duration_minutes,
            coach["buffer_minutes"],
            [(b.starts_at, b.blocked_until) for b in busy],
            window,
        )
        if starts:
            return starts[0]
        cursor = chunk_end
    return None


def public_coaches(conn: psycopg.Connection, now: datetime | None = None) -> list[dict[str, Any]]:
    """
    Coachs actifs ET réservables, par ordre alphabétique (aucune mise en avant), avec le prix
    de départ et le prochain créneau (cahier, section 3 et CA-01).
    """
    now = now or utcnow()
    rows = conn.execute(
        f"""
        SELECT {COACH_COLUMNS} FROM coaches
        WHERE status = 'active' AND charges_enabled AND siret IS NOT NULL AND siret <> ''
        ORDER BY lower(display_name), id
        """
    ).fetchall()
    result = []
    for coach in rows:
        offers = list_offers(conn, coach["id"], active_only=True)
        if not offers:
            continue
        shortest = min(offer["duration_minutes"] for offer in offers)
        result.append(
            {
                "coach": coach,
                "offers": offers,
                "min_price_cents": min(offer["price_cents"] for offer in offers),
                "next_slot": next_slot(conn, coach, duration_minutes=shortest, now=now),
                "verified_references": bool(list_references(conn, coach["id"], verified_only=True)),
            }
        )
    return result


def active_public_slugs(conn: psycopg.Connection) -> list[dict[str, Any]]:
    """Profils publics réservables (plan du site)."""
    return conn.execute(
        """
        SELECT c.slug, c.updated_at FROM coaches c
        WHERE c.status = 'active' AND c.charges_enabled AND c.siret IS NOT NULL AND c.siret <> ''
          AND EXISTS (SELECT 1 FROM coach_offers o WHERE o.coach_id = c.id AND o.active)
        ORDER BY lower(c.display_name), c.id
        """
    ).fetchall()


__all__ = [
    "PAID_STATUSES",
    "PENDING_STATUSES",
    "CoachingError",
]
