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

import psycopg

from app.services import coaching_audit
from app.services.coaching_rules import (
    CELL_MINUTES,
    PAID_STATUSES,
    PENDING_STATUSES,
    WEEKLY_MAX_MINUTE,
    WEEKLY_MIN_MINUTE,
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

COACH_COLUMNS = (
    "id, user_id, slug, status, display_name, tagline, bio, roles, languages, specialties, "
    "location, timezone, buffer_minutes, photo_url, banner_url, siret, discord_private, "
    "visio_url, member_badge, stripe_account_id, charges_enabled, payouts_enabled, "
    "details_submitted, requirements_due, created_at, updated_at"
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
    "location",
    "timezone",
    "buffer_minutes",
    "photo_url",
    "banner_url",
    "siret",
    "discord_private",
    "visio_url",
)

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


def readiness(conn: psycopg.Connection, coach: Mapping[str, Any]) -> list[str]:
    """Ce qu'il manque au coach pour être réservable (bandeau de son espace)."""
    missing: list[str] = []
    if not coach["display_name"] or not coach["bio"] or not coach["photo_url"]:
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
        "SELECT count(*) AS n FROM coach_weekly_slots WHERE coach_id = %s", (coach["id"],)
    ).fetchone()
    if not slots or slots["n"] == 0:
        missing.append("availability")
    return missing


def search_users(conn: psycopg.Connection, query: str) -> list[dict[str, Any]]:
    """Comptes du site par pseudo (création d'un coach, bêta-testeurs)."""
    escaped = query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return conn.execute(
        """
        SELECT u.id, u.display_name, u.avatar_url, u.discord_id,
               EXISTS (SELECT 1 FROM coaches c WHERE c.user_id = u.id) AS is_coach,
               EXISTS (
                   SELECT 1 FROM players p
                   WHERE p.discord_id = u.discord_id AND 'coaching_beta' = ANY(p.admin_roles)
               ) AS is_beta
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
        {**{field: values[field] for field in fields}, "id": coach_id},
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
        SELECT {", ".join("c." + col.strip() for col in COACH_COLUMNS.split(","))},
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


def list_weekly(conn: psycopg.Connection, coach_id: UUID) -> list[dict[str, Any]]:
    return conn.execute(
        "SELECT weekday, start_local, end_local FROM coach_weekly_slots WHERE coach_id = %s "
        "ORDER BY weekday, start_local",
        (coach_id,),
    ).fetchall()


def list_exceptions(
    conn: psycopg.Connection, coach_id: UUID, *, since: date | None = None
) -> list[dict[str, Any]]:
    return conn.execute(
        "SELECT id, date_local, start_local, end_local, kind FROM coach_exceptions "
        "WHERE coach_id = %s AND date_local >= %s ORDER BY date_local, start_local, id",
        (coach_id, since or date.min),
    ).fetchall()


def load_availability(
    conn: psycopg.Connection, coach: Mapping[str, Any], now: datetime | None = None
) -> Availability:
    """Agenda du coach (exceptions passées ignorées : elles ne servent plus)."""
    now = now or utcnow()
    since = now.astimezone(zone(coach["timezone"])).date() - timedelta(days=2)
    return Availability.from_rows(
        coach["timezone"],
        list_weekly(conn, coach["id"]),
        list_exceptions(conn, coach["id"], since=since),
    )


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


def _validate_weekly(slots: Iterable[Mapping[str, Any]]) -> dict[int, list[tuple[int, int]]]:
    by_day: dict[int, list[tuple[int, int]]] = {}
    for slot in slots:
        start, end, weekday = slot["start_local"], slot["end_local"], slot["weekday"]
        if not 0 <= weekday <= 6:
            raise CoachingError("Jour invalide.")
        if start % CELL_MINUTES or end % CELL_MINUTES:
            raise CoachingError("Les plages se calent sur des demi-heures.")
        if not (WEEKLY_MIN_MINUTE <= start < end <= WEEKLY_MAX_MINUTE):
            raise CoachingError("Les plages vont de 06:00 à 24:00.")
        by_day.setdefault(weekday, []).append((start, end))
    return {day: normalize_ranges(ranges) for day, ranges in by_day.items()}


def replace_weekly(
    conn: psycopg.Connection, coach: Mapping[str, Any], slots: Sequence[Mapping[str, Any]]
) -> list[dict[str, Any]]:
    """Enregistre la semaine type ; refusé si une séance confirmée n'y tiendrait plus."""
    by_day = _validate_weekly(slots)
    rows = [(day, start, end) for day, ranges in sorted(by_day.items()) for start, end in ranges]
    conn.execute("SELECT id FROM coaches WHERE id = %s FOR UPDATE", (coach["id"],))
    current = load_availability(conn, coach)
    candidate = Availability(tz=current.tz, weekly=tuple(rows), exceptions=current.exceptions)
    _raise_conflicts(_conflicts(candidate, future_confirmed(conn, coach["id"])))
    conn.execute("DELETE FROM coach_weekly_slots WHERE coach_id = %s", (coach["id"],))
    for day, start, end in rows:
        conn.execute(
            "INSERT INTO coach_weekly_slots (coach_id, weekday, start_local, end_local) "
            "VALUES (%s, %s, %s, %s)",
            (coach["id"], day, start, end),
        )
    conn.commit()
    return list_weekly(conn, coach["id"])


def add_exceptions(
    conn: psycopg.Connection,
    coach: Mapping[str, Any],
    kind: str,
    days: Sequence[tuple[date, int, int]],
) -> list[dict[str, Any]]:
    """Ajoute des exceptions (une par jour) ; une fermeture sous une séance confirmée est refusée."""
    if not days:
        raise CoachingError("Aucune date.")
    if len(days) > 120:
        raise CoachingError("Une période de 120 jours au plus.")
    for _, start, end in days:
        if start % CELL_MINUTES or end % CELL_MINUTES or not (0 <= start < end <= 1440):
            raise CoachingError("Horaires invalides (demi-heures, de 00:00 à 24:00).")
    conn.execute("SELECT id FROM coaches WHERE id = %s FOR UPDATE", (coach["id"],))
    current = load_availability(conn, coach)
    if kind == "closed":
        candidate = Availability(
            tz=current.tz,
            weekly=current.weekly,
            exceptions=(*current.exceptions, *((d, s, e, "closed") for d, s, e in days)),
        )
        _raise_conflicts(_conflicts(candidate, future_confirmed(conn, coach["id"])))
    for day, start, end in days:
        conn.execute(
            "INSERT INTO coach_exceptions (coach_id, date_local, start_local, end_local, kind) "
            "VALUES (%s, %s, %s, %s, %s)",
            (coach["id"], day, start, end, kind),
        )
    conn.commit()
    return list_exceptions(conn, coach["id"], since=utcnow().date() - timedelta(days=1))


def delete_exception(
    conn: psycopg.Connection, coach: Mapping[str, Any], exception_id: UUID
) -> None:
    row = conn.execute(
        "SELECT id, kind FROM coach_exceptions WHERE id = %s AND coach_id = %s",
        (exception_id, coach["id"]),
    ).fetchone()
    if row is None:
        raise CoachingError("Exception introuvable.", status=404)
    if row["kind"] == "open":  # retirer un créneau ouvert revient à fermer : même vérification
        conn.execute("SELECT id FROM coaches WHERE id = %s FOR UPDATE", (coach["id"],))
        current = load_availability(conn, coach)
        remaining = [x for x in list_exceptions(conn, coach["id"]) if x["id"] != exception_id]
        candidate = Availability.from_rows(coach["timezone"], [], remaining)
        candidate = Availability(
            tz=current.tz, weekly=current.weekly, exceptions=candidate.exceptions
        )
        _raise_conflicts(_conflicts(candidate, future_confirmed(conn, coach["id"])))
    conn.execute("DELETE FROM coach_exceptions WHERE id = %s", (exception_id,))
    conn.commit()


def locked_cells(
    conn: psycopg.Connection, coach: Mapping[str, Any], now: datetime | None = None
) -> list[dict[str, Any]]:
    """Séances confirmées à venir, en heure locale du coach (verrous de la grille d'édition)."""
    tz = zone(coach["timezone"])
    locks = []
    for booking in future_confirmed(conn, coach["id"], now):
        day, start = utc_to_local(booking["starts_at"], tz)
        end_day, end = utc_to_local(booking["ends_at"], tz)
        if end_day != day:
            end = 1440
        locks.append(
            {
                "booking_id": booking["id"],
                "date_local": day,
                "weekday": day.weekday(),
                "start_local": start,
                "end_local": end,
            }
        )
    return locks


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
    if not availability.weekly and not any(e[3] == "open" for e in availability.exceptions):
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
