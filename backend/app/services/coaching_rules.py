"""
Règles du coaching sans base ni réseau : montants, âge, disponibilités et créneaux.

Tout est en fonctions pures (testables seules, cf. tests/test_coaching_rules.py). Les heures
d'agenda d'un coach sont saisies en heure LOCALE de son fuseau, en minutes depuis minuit
(`coach_weekly_slots`, `coach_exceptions`) ; tout le reste (séances, calendrier public) est en UTC.

Calcul des créneaux (cahier des charges, section 7.2) :
- l'agenda est découpé en cellules de 30 min d'heure locale : semaine type + exceptions `open`,
  moins les exceptions `closed` ;
- chaque cellule est convertie en UTC sur SA date (`zoneinfo`) : la semaine type reste à la même
  heure locale lors des changements d'heure. Une heure locale inexistante (passage à l'heure
  d'été) n'existe pas en UTC et n'est donc jamais proposée ; une heure ambiguë (passage à l'heure
  d'hiver) prend la première occurrence (`fold=0`), la seconde n'est pas proposée ;
- un départ est proposé si toute la durée de l'offre plus la pause du coach tient dans des
  cellules ouvertes consécutives et ne chevauche aucune séance bloquante.
"""

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta
from typing import Any, Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

CELL = timedelta(minutes=30)
CELL_MINUTES = 30
DAY_MINUTES = 24 * 60
# Plages de la semaine type : entre 06:00 et 24:00 (cahier des charges, section 6).
WEEKLY_MIN_MINUTE = 6 * 60
WEEKLY_MAX_MINUTE = DAY_MINUTES

MIN_AGE = 13
ADULT_AGE = 18

CellState = Literal["free", "booked", "holding", "closed", "mine"]

# Statuts qui bloquent le créneau (cahier des charges, section 7.1).
PENDING_STATUSES = ("pending_payment", "pending_parent")
PAID_STATUSES = ("confirmed", "completed", "no_show_student", "no_show_coach")
BLOCKING_STATUSES = PENDING_STATUSES + PAID_STATUSES


# --- Montants ------------------------------------------------------------------------------


def compute_amounts(price_cents: int, commission_bps: int) -> tuple[int, int]:
    """commission_bps : 1000 = 10 %. Arrondi au centime, demi vers le haut."""
    commission = (price_cents * commission_bps + 5000) // 10000
    return commission, price_cents - commission  # (commission, net_coach)


def prorated_commission(commission_cents: int, amount_cents: int, total_cents: int) -> int:
    """Part de commission rendue pour un remboursement de `amount_cents` sur `total_cents`."""
    if total_cents <= 0:
        return 0
    return (commission_cents * amount_cents + total_cents // 2) // total_cents


# --- Âge -----------------------------------------------------------------------------------


def age_on(birth_date: date, on: date) -> int:
    """Âge révolu à la date `on` (un anniversaire le 29 février compte le 1er mars)."""
    years = on.year - birth_date.year
    return years - ((on.month, on.day) < (birth_date.month, birth_date.day))


def is_minor(birth_date: date, on: date) -> bool:
    return age_on(birth_date, on) < ADULT_AGE


# --- Fuseaux -------------------------------------------------------------------------------


def zone(name: str | None) -> ZoneInfo:
    """Fuseau IANA ; `Europe/Paris` si le nom est vide ou inconnu."""
    try:
        return ZoneInfo(name or "Europe/Paris")
    except (ZoneInfoNotFoundError, ValueError):
        return ZoneInfo("Europe/Paris")


def is_valid_timezone(name: str) -> bool:
    try:
        ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError):
        return False
    return "/" in name or name == "UTC"


def as_utc(moment: datetime) -> datetime:
    if moment.tzinfo is None:
        raise ValueError("date sans fuseau horaire")
    return moment.astimezone(UTC)


def local_to_utc(day: date, minute: int, tz: ZoneInfo) -> datetime | None:
    """
    Instant UTC de `day` à `minute` (heure locale de `tz`), ou None si cette heure n'existe pas
    (passage à l'heure d'été). Une heure ambiguë prend la première occurrence (`fold=0`).
    """
    day = day + timedelta(days=minute // DAY_MINUTES)
    minute %= DAY_MINUTES
    wall = datetime.combine(day, time(minute // 60, minute % 60))
    moment = wall.replace(tzinfo=tz, fold=0)
    utc = moment.astimezone(UTC)
    # Aller-retour : une heure inexistante ne retombe pas sur la même heure murale.
    if utc.astimezone(tz).replace(tzinfo=None) != wall:
        return None
    return utc


def utc_to_local(moment: datetime, tz: ZoneInfo) -> tuple[date, int]:
    """(date locale, minutes depuis minuit) d'un instant UTC dans le fuseau `tz`."""
    local = as_utc(moment).astimezone(tz)
    return local.date(), local.hour * 60 + local.minute


def week_bounds(monday: date, tz: ZoneInfo) -> tuple[datetime, datetime]:
    """Début (lundi 00:00) et fin (lundi suivant 00:00) d'une semaine, en UTC, dans `tz`."""
    start = datetime.combine(monday, time(0), tzinfo=tz).astimezone(UTC)
    end = datetime.combine(monday + timedelta(days=7), time(0), tzinfo=tz).astimezone(UTC)
    return start, end


def monday_of(day: date) -> date:
    return day - timedelta(days=day.weekday())


# --- Disponibilités ------------------------------------------------------------------------


@dataclass(frozen=True)
class Availability:
    """Agenda d'un coach : semaine type et exceptions, en heure locale de `tz`."""

    tz: ZoneInfo
    # (jour 0 = lundi, début, fin) en minutes depuis minuit.
    weekly: Sequence[tuple[int, int, int]] = ()
    # (date locale, début, fin, "open" | "closed").
    exceptions: Sequence[tuple[date, int, int, str]] = ()
    _by_day: dict[date, list[tuple[int, int, str]]] = field(
        default_factory=dict, init=False, repr=False, compare=False
    )

    def __post_init__(self) -> None:
        for day, start, end, kind in self.exceptions:
            self._by_day.setdefault(day, []).append((start, end, kind))

    @classmethod
    def from_rows(
        cls,
        timezone: str | None,
        weekly: Iterable[Mapping[str, Any]],
        exceptions: Iterable[Mapping[str, Any]],
    ) -> "Availability":
        return cls(
            tz=zone(timezone),
            weekly=tuple((r["weekday"], r["start_local"], r["end_local"]) for r in weekly),
            exceptions=tuple(
                (r["date_local"], r["start_local"], r["end_local"], r["kind"]) for r in exceptions
            ),
        )

    def open_indexes(self, day: date) -> set[int]:
        """Cellules de 30 min ouvertes ce jour-là (index 0 à 47, heure locale)."""
        cells: set[int] = set()
        weekday = day.weekday()
        for wd, start, end in self.weekly:
            if wd == weekday:
                cells.update(range(start // CELL_MINUTES, end // CELL_MINUTES))
        for start, end, kind in self._by_day.get(day, ()):
            if kind == "open":
                cells.update(range(start // CELL_MINUTES, end // CELL_MINUTES))
        for start, end, kind in self._by_day.get(day, ()):
            if kind == "closed":
                cells.difference_update(range(start // CELL_MINUTES, end // CELL_MINUTES))
        return cells

    def open_cells(self, start: datetime, end: datetime) -> set[datetime]:
        """Débuts (UTC) des cellules ouvertes dans [start, end)."""
        start, end = as_utc(start), as_utc(end)
        first = start.astimezone(self.tz).date() - timedelta(days=1)
        last = end.astimezone(self.tz).date() + timedelta(days=1)
        cells: set[datetime] = set()
        day = first
        while day <= last:
            for index in self.open_indexes(day):
                moment = local_to_utc(day, index * CELL_MINUTES, self.tz)
                if moment is not None and start <= moment < end:
                    cells.add(moment)
            day += timedelta(days=1)
        return cells


Interval = tuple[datetime, datetime]


def overlaps(start: datetime, end: datetime, busy: Iterable[Interval]) -> bool:
    return any(b_start < end and start < b_end for b_start, b_end in busy)


def cells_needed(duration_minutes: int, buffer_minutes: int) -> int:
    """Cellules de 30 min à trouver ouvertes : durée + pause, arrondi à la cellule supérieure."""
    total = duration_minutes + buffer_minutes
    return -(-total // CELL_MINUTES)


@dataclass(frozen=True)
class Window:
    """Fenêtre de réservation : de maintenant + préavis à maintenant + horizon."""

    earliest: datetime
    latest: datetime

    @classmethod
    def build(cls, now: datetime, min_notice_hours: int, horizon_days: int) -> "Window":
        now = as_utc(now)
        return cls(now + timedelta(hours=min_notice_hours), now + timedelta(days=horizon_days))

    def contains(self, start: datetime) -> bool:
        return self.earliest <= start <= self.latest


def is_valid_start(
    availability: Availability,
    start: datetime,
    duration_minutes: int,
    buffer_minutes: int,
    busy: Sequence[Interval],
    window: Window,
) -> bool:
    """Le départ `start` est-il réservable pour une offre de `duration_minutes` ?"""
    start = as_utc(start)
    if start.second or start.microsecond or start.minute % CELL_MINUTES:
        return False
    if not window.contains(start):
        return False
    count = cells_needed(duration_minutes, buffer_minutes)
    cells = availability.open_cells(start, start + count * CELL)
    if any(start + index * CELL not in cells for index in range(count)):
        return False
    end = start + timedelta(minutes=duration_minutes + buffer_minutes)
    return not overlaps(start, end, busy)


def valid_starts(
    availability: Availability,
    range_start: datetime,
    range_end: datetime,
    duration_minutes: int,
    buffer_minutes: int,
    busy: Sequence[Interval],
    window: Window,
) -> list[datetime]:
    """Départs réservables (UTC, triés) dont le début tombe dans [range_start, range_end)."""
    range_start, range_end = as_utc(range_start), as_utc(range_end)
    count = cells_needed(duration_minutes, buffer_minutes)
    cells = availability.open_cells(range_start, range_end + count * CELL)
    total = timedelta(minutes=duration_minutes + buffer_minutes)
    starts = []
    for cell in sorted(cells):
        if not (range_start <= cell < range_end) or not window.contains(cell):
            continue
        if any(cell + index * CELL not in cells for index in range(1, count)):
            continue
        if not overlaps(cell, cell + total, busy):
            starts.append(cell)
    return starts


@dataclass(frozen=True)
class BusyBooking:
    """Séance qui bloque l'agenda, vue du calendrier (jamais l'identité de l'élève)."""

    starts_at: datetime
    ends_at: datetime
    blocked_until: datetime
    status: str
    mine: bool = False


def calendar_cells(
    availability: Availability,
    range_start: datetime,
    range_end: datetime,
    bookings: Sequence[BusyBooking],
    window: Window,
) -> list[tuple[datetime, CellState]]:
    """
    État de chaque cellule de 30 min de [range_start, range_end) qui n'est pas « fermée »
    (les autres le sont : la réponse reste légère). Priorité : ma séance, réservé, en cours de
    réservation, libre. La pause après une séance est fermée.
    """
    range_start, range_end = as_utc(range_start), as_utc(range_end)
    open_cells = availability.open_cells(range_start, range_end)
    result: list[tuple[datetime, CellState]] = []
    cursor = range_start
    while cursor < range_end:
        cell_end = cursor + CELL
        state: CellState = "closed"
        covering = [b for b in bookings if b.starts_at < cell_end and cursor < b.ends_at]
        in_pause = any(b.ends_at <= cursor < b.blocked_until for b in bookings)
        if any(b.mine for b in covering):
            state = "mine"
        elif any(b.status in PAID_STATUSES for b in covering):
            state = "booked"
        elif covering:
            state = "holding"
        elif not in_pause and cursor in open_cells and window.contains(cursor):
            state = "free"
        if state != "closed":
            result.append((cursor, state))
        cursor = cell_end
    return result


# --- Édition de la semaine type ------------------------------------------------------------


def normalize_ranges(ranges: Iterable[tuple[int, int]]) -> list[tuple[int, int]]:
    """Plages triées, celles qui se touchent ou se chevauchent fusionnées."""
    merged: list[tuple[int, int]] = []
    for start, end in sorted(ranges):
        if merged and start <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(merged[-1][1], end))
        else:
            merged.append((start, end))
    return merged


def booking_fits(availability: Availability, starts_at: datetime, ends_at: datetime) -> bool:
    """La séance tient-elle entièrement dans l'agenda ouvert ? (refus de fermer sous une séance)"""
    starts_at, ends_at = as_utc(starts_at), as_utc(ends_at)
    cells = availability.open_cells(starts_at, ends_at)
    cursor = starts_at
    while cursor < ends_at:
        if cursor not in cells:
            return False
        cursor += CELL
    return True
