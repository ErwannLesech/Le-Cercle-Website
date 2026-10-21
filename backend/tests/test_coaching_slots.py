"""Calcul des créneaux de coaching (fonctions pures : aucune base requise)."""

from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

import pytest

from app.services import coaching_slots as slots

PARIS = ZoneInfo("Europe/Paris")


def utc(*args: int) -> datetime:
    return datetime(*args, tzinfo=UTC)


def rule(weekday: int, start: str, end: str, **extra: object) -> dict[str, object]:
    return {
        "weekday": weekday,
        "start_time": time.fromisoformat(start),
        "end_time": time.fromisoformat(end),
        **extra,
    }


def test_fusion_des_intervalles_qui_se_touchent() -> None:
    merged = slots.merge(
        [(utc(2026, 1, 1, 10), utc(2026, 1, 1, 11)), (utc(2026, 1, 1, 11), utc(2026, 1, 1, 12))]
    )
    assert merged == [(utc(2026, 1, 1, 10), utc(2026, 1, 1, 12))]


def test_soustraction_coupe_une_fenetre_en_deux() -> None:
    free = slots.subtract(
        [(utc(2026, 1, 1, 10), utc(2026, 1, 1, 14))],
        [(utc(2026, 1, 1, 11), utc(2026, 1, 1, 12))],
    )
    assert free == [
        (utc(2026, 1, 1, 10), utc(2026, 1, 1, 11)),
        (utc(2026, 1, 1, 12), utc(2026, 1, 1, 14)),
    ]


def test_soustraction_qui_recouvre_tout() -> None:
    assert (
        slots.subtract(
            [(utc(2026, 1, 1, 10), utc(2026, 1, 1, 11))],
            [(utc(2026, 1, 1, 9), utc(2026, 1, 1, 12))],
        )
        == []
    )


def test_semaine_type_lue_dans_le_fuseau_du_coach() -> None:
    # Mardi 6 janvier 2026 (heure d'hiver, UTC+1) : 18h-21h Paris = 17h-20h UTC.
    windows = slots.expand_rules(
        [rule(1, "18:00", "21:00")], PARIS, utc(2026, 1, 5), utc(2026, 1, 12)
    )
    assert windows == [(utc(2026, 1, 6, 17), utc(2026, 1, 6, 20))]


def test_heure_d_ete_decale_l_utc_mais_pas_l_heure_locale() -> None:
    # Mardi 7 juillet 2026 (UTC+2) : 18h-21h Paris = 16h-19h UTC.
    windows = slots.expand_rules(
        [rule(1, "18:00", "21:00")], PARIS, utc(2026, 7, 6), utc(2026, 7, 13)
    )
    assert windows == [(utc(2026, 7, 7, 16), utc(2026, 7, 7, 19))]


def test_validite_de_la_regle() -> None:
    rules = [rule(1, "18:00", "20:00", valid_from=date(2026, 1, 13))]
    windows = slots.expand_rules(rules, PARIS, utc(2026, 1, 5), utc(2026, 1, 21))
    assert [w[0].day for w in windows] == [13, 20]  # le mardi 6 est avant `valid_from`


def test_les_fenetres_sont_bornees_a_la_plage_demandee() -> None:
    windows = slots.expand_rules(
        [rule(1, "18:00", "21:00")], PARIS, utc(2026, 1, 6, 18), utc(2026, 1, 6, 19)
    )
    assert windows == [(utc(2026, 1, 6, 18), utc(2026, 1, 6, 19))]


def test_disponibilite_reelle_retire_conges_et_reservations() -> None:
    exceptions = [
        {"kind": "block", "starts_at": utc(2026, 1, 6, 19), "ends_at": utc(2026, 1, 6, 19, 30)},
        {"kind": "extra", "starts_at": utc(2026, 1, 7, 10), "ends_at": utc(2026, 1, 7, 12)},
    ]
    busy = [(utc(2026, 1, 6, 17), utc(2026, 1, 6, 18))]
    free = slots.free_windows(
        [rule(1, "18:00", "21:00")], exceptions, busy, PARIS, utc(2026, 1, 5), utc(2026, 1, 12)
    )
    assert free == [
        (utc(2026, 1, 6, 18), utc(2026, 1, 6, 19)),
        (utc(2026, 1, 6, 19, 30), utc(2026, 1, 6, 20)),
        (utc(2026, 1, 7, 10), utc(2026, 1, 7, 12)),
    ]


def test_debuts_de_creneaux_par_pas_et_delai_minimal() -> None:
    windows = [(utc(2026, 1, 6, 17), utc(2026, 1, 6, 19))]
    starts = slots.slot_starts(windows, timedelta(hours=1), timedelta(minutes=30), utc(2026, 1, 1))
    assert starts == [utc(2026, 1, 6, 17), utc(2026, 1, 6, 17, 30), utc(2026, 1, 6, 18)]
    late = slots.slot_starts(
        windows, timedelta(hours=1), timedelta(minutes=30), utc(2026, 1, 6, 17, 15)
    )
    assert late == [utc(2026, 1, 6, 17, 30), utc(2026, 1, 6, 18)]


def test_une_seance_plus_longue_que_la_fenetre_n_a_pas_de_creneau() -> None:
    windows = [(utc(2026, 1, 6, 17), utc(2026, 1, 6, 18))]
    assert not slots.slot_starts(
        windows, timedelta(hours=2), timedelta(minutes=30), utc(2026, 1, 1)
    )


def test_is_free() -> None:
    windows = [(utc(2026, 1, 6, 17), utc(2026, 1, 6, 19))]
    assert slots.is_free(windows, utc(2026, 1, 6, 17), utc(2026, 1, 6, 18))
    assert not slots.is_free(windows, utc(2026, 1, 6, 18, 30), utc(2026, 1, 6, 19, 30))


def test_serie_hebdomadaire_garde_l_heure_locale_apres_le_changement_d_heure() -> None:
    # Dimanche 22 mars 2026 : passage à l'heure d'été (Paris). 18h locale = 17h UTC puis 16h UTC.
    first = datetime(2026, 3, 19, 18, tzinfo=PARIS).astimezone(UTC)
    series = slots.series_starts(first, PARIS, 3, 7)
    assert [s.astimezone(PARIS).hour for s in series] == [18, 18, 18]
    assert series[0].hour == 17 and series[2].hour == 16


@pytest.mark.parametrize(
    ("price", "bp", "expected"),
    [(5000, 1000, 500), (1999, 1000, 200), (1995, 1000, 200), (1994, 1000, 199), (0, 1000, 0)],
)
def test_commission_arrondie_au_centime(price: int, bp: int, expected: int) -> None:
    assert slots.commission_cents(price, bp) == expected


def test_commission_et_net_font_le_prix() -> None:
    for price in (1, 999, 1234, 4567):
        commission = slots.commission_cents(price, 1000)
        assert commission + (price - commission) == price


@pytest.mark.parametrize(
    ("birth", "today", "age", "minor"),
    [
        (date(2008, 6, 15), date(2026, 6, 14), 17, True),
        (date(2008, 6, 15), date(2026, 6, 15), 18, False),
        (date(2012, 2, 29), date(2026, 2, 28), 13, True),
    ],
)
def test_age_et_minorite(birth: date, today: date, age: int, minor: bool) -> None:
    assert slots.age_on(birth, today) == age
    assert slots.is_minor(birth, today) is minor
