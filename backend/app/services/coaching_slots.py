"""
Calcul des créneaux de coaching : fonctions pures, sans base ni horloge (testables seules).

Un coach décrit sa disponibilité par une semaine type (jour, heures, lues dans SON fuseau) et
par des exceptions (congés `block`, créneaux ajoutés `extra`). Aucun créneau n'est stocké :
on les calcule à la demande, en UTC, en retirant les réservations déjà prises
(docs/coaching.md, « Règles métier »).
"""

from collections.abc import Iterable, Mapping, Sequence
from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

Interval = tuple[datetime, datetime]

BASIS_POINTS = 10_000
ADULT_AGE = 18


def _utc(moment: datetime) -> datetime:
    if moment.tzinfo is None:
        raise ValueError("date sans fuseau horaire")
    return moment.astimezone(UTC)


def merge(intervals: Iterable[Interval]) -> list[Interval]:
    """Intervalles triés, ceux qui se touchent ou se chevauchent fusionnés."""
    merged: list[Interval] = []
    for start, end in sorted(intervals):
        if merged and start <= merged[-1][1]:
            if end > merged[-1][1]:
                merged[-1] = (merged[-1][0], end)
        else:
            merged.append((start, end))
    return merged


def subtract(windows: Iterable[Interval], busy: Iterable[Interval]) -> list[Interval]:
    """Les `windows` privées des périodes `busy`."""
    blocked = merge(busy)
    result: list[Interval] = []
    for start, end in merge(windows):
        cursor = start
        for busy_start, busy_end in blocked:
            if busy_end <= cursor or busy_start >= end:
                continue
            if busy_start > cursor:
                result.append((cursor, busy_start))
            cursor = max(cursor, busy_end)
            if cursor >= end:
                break
        if cursor < end:
            result.append((cursor, end))
    return result


def expand_rules(
    rules: Iterable[Mapping[str, Any]], tz: ZoneInfo, start: datetime, end: datetime
) -> list[Interval]:
    """
    Fenêtres de disponibilité (UTC) de la semaine type entre `start` et `end`.

    Chaque règle (`weekday` 0 = lundi, `start_time`, `end_time`, `valid_from`, `valid_until`)
    est lue dans le fuseau du coach : « 18h-21h le mardi » reste 18h-21h à l'heure locale
    quand l'heure d'été change, ce qui décale les créneaux en UTC.
    """
    start, end = _utc(start), _utc(end)
    rules = list(rules)
    windows: list[Interval] = []
    day = start.astimezone(tz).date() - timedelta(days=1)
    last = end.astimezone(tz).date() + timedelta(days=1)
    while day <= last:
        for rule in rules:
            if rule["weekday"] != day.weekday():
                continue
            if rule.get("valid_from") and day < rule["valid_from"]:
                continue
            if rule.get("valid_until") and day > rule["valid_until"]:
                continue
            begin = datetime.combine(day, rule["start_time"], tzinfo=tz).astimezone(UTC)
            finish = datetime.combine(day, rule["end_time"], tzinfo=tz).astimezone(UTC)
            begin, finish = max(begin, start), min(finish, end)
            if begin < finish:
                windows.append((begin, finish))
        day += timedelta(days=1)
    return merge(windows)


def free_windows(
    rules: Iterable[Mapping[str, Any]],
    exceptions: Iterable[Mapping[str, Any]],
    busy: Iterable[Interval],
    tz: ZoneInfo,
    start: datetime,
    end: datetime,
) -> list[Interval]:
    """Disponibilité réelle : semaine type + créneaux ajoutés, moins congés et réservations."""
    exceptions = list(exceptions)
    windows = expand_rules(rules, tz, start, end)
    windows += [
        (_utc(e["starts_at"]), _utc(e["ends_at"])) for e in exceptions if e["kind"] == "extra"
    ]
    blocked = [
        (_utc(e["starts_at"]), _utc(e["ends_at"])) for e in exceptions if e["kind"] == "block"
    ]
    blocked += [(_utc(a), _utc(b)) for a, b in busy]
    start, end = _utc(start), _utc(end)
    clipped = [(max(a, start), min(b, end)) for a, b in windows if max(a, start) < min(b, end)]
    return subtract(clipped, blocked)


def slot_starts(
    windows: Sequence[Interval],
    duration: timedelta,
    step: timedelta,
    earliest: datetime,
) -> list[datetime]:
    """Débuts possibles d'une séance de `duration`, de `step` en `step` dans chaque fenêtre."""
    earliest = _utc(earliest)
    starts: list[datetime] = []
    for begin, finish in windows:
        cursor = begin
        while cursor + duration <= finish:
            if cursor >= earliest:
                starts.append(cursor)
            cursor += step
    return starts


def is_free(windows: Sequence[Interval], start: datetime, end: datetime) -> bool:
    """Vrai si [start, end] tient entièrement dans une fenêtre libre."""
    start, end = _utc(start), _utc(end)
    return any(begin <= start and end <= finish for begin, finish in windows)


def series_starts(first: datetime, tz: ZoneInfo, count: int, interval_days: int) -> list[datetime]:
    """
    Débuts d'une série : la même heure LOCALE du coach, tous les `interval_days` jours (une
    série hebdomadaire de 18h reste à 18h après le changement d'heure).
    """
    local = _utc(first).astimezone(tz)
    return [
        datetime.combine(
            local.date() + timedelta(days=interval_days * index),
            local.timetz().replace(tzinfo=None),
            tzinfo=tz,
        ).astimezone(UTC)
        for index in range(count)
    ]


def commission_cents(price_cents: int, rate_bp: int) -> int:
    """Commission de la structure, arrondie au centime le plus proche (moitié vers le haut)."""
    return (price_cents * rate_bp + BASIS_POINTS // 2) // BASIS_POINTS


def age_on(birth_date: date, today: date) -> int:
    years = today.year - birth_date.year
    return years - ((today.month, today.day) < (birth_date.month, birth_date.day))


def is_minor(birth_date: date, today: date) -> bool:
    return age_on(birth_date, today) < ADULT_AGE


__all__ = [
    "Interval",
    "age_on",
    "commission_cents",
    "expand_rules",
    "free_windows",
    "is_free",
    "is_minor",
    "merge",
    "series_starts",
    "slot_starts",
    "subtract",
]
