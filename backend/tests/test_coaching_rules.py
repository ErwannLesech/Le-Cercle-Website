"""Règles du coaching sans base : montants, âge, créneaux, fuseaux et changements d'heure."""

from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

from app.services.coaching_rules import (
    Availability,
    BusyBooking,
    Window,
    age_on,
    booking_fits,
    calendar_cells,
    compute_amounts,
    is_valid_start,
    local_to_utc,
    normalize_ranges,
    prorated_commission,
    valid_starts,
    week_bounds,
)

PARIS = ZoneInfo("Europe/Paris")
# Fenêtre très large : ces tests ne portent pas sur le préavis ni l'horizon.
OPEN_WINDOW = Window(datetime(2000, 1, 1, tzinfo=UTC), datetime(2100, 1, 1, tzinfo=UTC))


def utc(*args: int) -> datetime:
    return datetime(*args, tzinfo=UTC)


# --- Montants ------------------------------------------------------------------------------


def test_montants_d_une_seance_a_25_euros() -> None:
    assert compute_amounts(2500, 1000) == (250, 2250)


def test_arrondi_au_centime_demi_vers_le_haut() -> None:
    assert compute_amounts(1005, 1000) == (101, 904)  # 100,5 → 101
    assert compute_amounts(1004, 1000) == (100, 904)  # 100,4 → 100
    assert compute_amounts(1, 1000) == (0, 1)
    assert compute_amounts(15, 1000) == (2, 13)  # 1,5 → 2


def test_plancher_et_taux_modifie() -> None:
    assert compute_amounts(1000, 1000) == (100, 900)
    assert compute_amounts(2500, 1250) == (313, 2187)  # 312,5 → 313
    assert compute_amounts(2500, 0) == (0, 2500)


def test_commission_rendue_au_prorata() -> None:
    assert prorated_commission(250, 2500, 2500) == 250
    assert prorated_commission(250, 1000, 2500) == 100
    assert prorated_commission(250, 1250, 2500) == 125
    assert prorated_commission(101, 1005, 1005) == 101


# --- Âge -----------------------------------------------------------------------------------


def test_age_revolu_a_la_date_de_la_seance() -> None:
    birth = date(2013, 6, 15)
    assert age_on(birth, date(2026, 6, 14)) == 12
    assert age_on(birth, date(2026, 6, 15)) == 13
    assert age_on(date(2008, 2, 29), date(2026, 2, 28)) == 17
    assert age_on(date(2008, 2, 29), date(2026, 3, 1)) == 18


# --- Fuseaux et changements d'heure --------------------------------------------------------


def test_heure_inexistante_au_passage_a_l_heure_d_ete() -> None:
    # Dimanche 29 mars 2026 : 02:00 → 03:00 à Paris.
    assert local_to_utc(date(2026, 3, 29), 2 * 60, PARIS) is None
    assert local_to_utc(date(2026, 3, 29), 2 * 60 + 30, PARIS) is None
    assert local_to_utc(date(2026, 3, 29), 3 * 60, PARIS) == utc(2026, 3, 29, 1, 0)


def test_heure_ambigue_prend_la_premiere_occurrence() -> None:
    # Dimanche 25 octobre 2026 : 03:00 → 02:00 ; 02:30 existe deux fois.
    assert local_to_utc(date(2026, 10, 25), 2 * 60 + 30, PARIS) == utc(2026, 10, 25, 0, 30)


def test_plage_en_heure_locale_ete_comme_hiver() -> None:
    # Lundi 18:00-19:00, en hiver et en été.
    agenda = Availability(
        tz=PARIS, slots=((date(2026, 1, 5), 18 * 60, 19 * 60), (date(2026, 7, 6), 18 * 60, 19 * 60))
    )
    winter = valid_starts(agenda, utc(2026, 1, 5), utc(2026, 1, 6), 60, 0, [], OPEN_WINDOW)
    summer = valid_starts(agenda, utc(2026, 7, 6), utc(2026, 7, 7), 60, 0, [], OPEN_WINDOW)
    assert winter == [utc(2026, 1, 5, 17, 0)]  # UTC+1
    assert summer == [utc(2026, 7, 6, 16, 0)]  # UTC+2


def test_changement_d_heure_de_mars() -> None:
    # Dimanche 29 mars 2026, plage 01:00-05:00 : 02:00 et 02:30 n'existent pas.
    availability = Availability(tz=PARIS, slots=((date(2026, 3, 29), 60, 300),))
    starts = valid_starts(availability, utc(2026, 3, 28), utc(2026, 3, 30), 30, 0, [], OPEN_WINDOW)
    locals_ = [s.astimezone(PARIS).strftime("%H:%M") for s in starts]
    assert locals_ == ["01:00", "01:30", "03:00", "03:30", "04:00", "04:30"]


def test_changement_d_heure_d_octobre() -> None:
    # Dimanche 25 octobre 2026, plage 01:00-04:00 : 02:00-03:00 est vécue deux fois, seule la
    # première occurrence est proposée.
    availability = Availability(tz=PARIS, slots=((date(2026, 10, 25), 60, 240),))
    starts = valid_starts(
        availability, utc(2026, 10, 24), utc(2026, 10, 26), 30, 0, [], OPEN_WINDOW
    )
    assert starts == [
        utc(2026, 10, 24, 23, 0),  # 01:00 CEST
        utc(2026, 10, 24, 23, 30),
        utc(2026, 10, 25, 0, 0),  # 02:00 CEST (première fois)
        utc(2026, 10, 25, 0, 30),
        utc(2026, 10, 25, 2, 0),  # 03:00 CET
        utc(2026, 10, 25, 2, 30),
    ]


# --- Créneaux ------------------------------------------------------------------------------


def monday_availability(start_h: int, end_h: int) -> Availability:
    """Lundi 5 janvier 2026, de `start_h` à `end_h` (heure de Paris)."""
    return Availability(tz=PARIS, slots=((date(2026, 1, 5), start_h * 60, end_h * 60),))


def test_duree_de_l_offre_doit_tenir_dans_la_plage() -> None:
    availability = monday_availability(18, 20)
    starts = valid_starts(availability, utc(2026, 1, 5), utc(2026, 1, 6), 60, 0, [], OPEN_WINDOW)
    assert starts == [utc(2026, 1, 5, 17, 0), utc(2026, 1, 5, 17, 30), utc(2026, 1, 5, 18, 0)]


def test_pause_du_coach_comptee_dans_la_plage_et_contre_les_seances() -> None:
    availability = monday_availability(18, 20)
    starts = valid_starts(availability, utc(2026, 1, 5), utc(2026, 1, 6), 60, 15, [], OPEN_WINDOW)
    # 60 min + 15 min de pause = 3 cellules : 19:00 locale ne tient plus.
    assert starts == [utc(2026, 1, 5, 17, 0), utc(2026, 1, 5, 17, 30)]
    busy = [(utc(2026, 1, 5, 18, 0), utc(2026, 1, 5, 19, 0))]  # 19:00-20:00 locale
    assert valid_starts(
        availability, utc(2026, 1, 5), utc(2026, 1, 6), 60, 0, busy, OPEN_WINDOW
    ) == [utc(2026, 1, 5, 17, 0)]


def test_chaque_semaine_a_ses_propres_plages() -> None:
    # Ouvert le lundi 5 janvier seulement : le lundi suivant reste fermé.
    availability = monday_availability(18, 20)
    starts = valid_starts(availability, utc(2026, 1, 5), utc(2026, 1, 20), 120, 0, [], OPEN_WINDOW)
    assert starts == [utc(2026, 1, 5, 17, 0)]


def test_plages_du_meme_jour_qui_se_touchent() -> None:
    availability = Availability(
        tz=PARIS,
        slots=((date(2026, 1, 6), 10 * 60, 11 * 60), (date(2026, 1, 6), 11 * 60, 12 * 60)),
    )
    starts = valid_starts(availability, utc(2026, 1, 6), utc(2026, 1, 7), 120, 0, [], OPEN_WINDOW)
    assert starts == [utc(2026, 1, 6, 9, 0)]


def test_preavis_et_horizon() -> None:
    days = (date(2026, 1, 5) + timedelta(days=d) for d in range(7))
    availability = Availability(tz=PARIS, slots=tuple((day, 6 * 60, 24 * 60) for day in days))
    now = utc(2026, 1, 5, 8, 0)
    window = Window.build(now, 12, 2)
    starts = valid_starts(availability, now, now + timedelta(days=5), 60, 0, [], window)
    assert min(starts) >= now + timedelta(hours=12)
    assert max(starts) <= now + timedelta(days=2)
    assert not is_valid_start(availability, now + timedelta(hours=11), 60, 0, [], window)
    assert not is_valid_start(availability, now + timedelta(days=3), 60, 0, [], window)


def test_depart_desaligne_refuse() -> None:
    availability = monday_availability(18, 20)
    assert not is_valid_start(availability, utc(2026, 1, 5, 17, 15), 60, 0, [], OPEN_WINDOW)
    assert is_valid_start(availability, utc(2026, 1, 5, 17, 0), 60, 0, [], OPEN_WINDOW)


def test_etats_du_calendrier() -> None:
    availability = monday_availability(18, 22)
    start, end = week_bounds(date(2026, 1, 5), PARIS)
    bookings = [
        BusyBooking(
            utc(2026, 1, 5, 17, 0), utc(2026, 1, 5, 18, 0), utc(2026, 1, 5, 18, 30), "confirmed"
        ),
        BusyBooking(
            utc(2026, 1, 5, 19, 0),
            utc(2026, 1, 5, 19, 30),
            utc(2026, 1, 5, 19, 30),
            "pending_payment",
        ),
        BusyBooking(
            utc(2026, 1, 5, 20, 0),
            utc(2026, 1, 5, 20, 30),
            utc(2026, 1, 5, 20, 30),
            "confirmed",
            mine=True,
        ),
    ]
    cells = dict(calendar_cells(availability, start, end, bookings, OPEN_WINDOW))
    assert cells[utc(2026, 1, 5, 17, 0)] == "booked"
    assert cells[utc(2026, 1, 5, 17, 30)] == "booked"
    assert utc(2026, 1, 5, 18, 0) not in cells  # pause après la séance : fermé
    assert cells[utc(2026, 1, 5, 18, 30)] == "free"
    assert cells[utc(2026, 1, 5, 19, 0)] == "holding"
    assert cells[utc(2026, 1, 5, 20, 0)] == "mine"
    assert cells[utc(2026, 1, 5, 20, 30)] == "free"
    assert all(state != "closed" for state in cells.values())


def test_seance_tient_dans_l_agenda() -> None:
    availability = monday_availability(18, 20)
    assert booking_fits(availability, utc(2026, 1, 5, 17, 0), utc(2026, 1, 5, 18, 0))
    assert not booking_fits(availability, utc(2026, 1, 5, 18, 30), utc(2026, 1, 5, 19, 30))


def test_plages_fusionnees() -> None:
    assert normalize_ranges([(600, 660), (360, 420), (420, 480), (650, 700)]) == [
        (360, 480),
        (600, 700),
    ]


def test_reservation_chez_soi_jamais_avec_une_cle_de_production() -> None:
    from app.core.config import Settings

    def allowed(flag: bool, key: str) -> bool:
        return Settings(
            coaching_allow_self_booking=flag, stripe_secret_key=key
        ).coaching_self_booking_allowed

    assert allowed(True, "sk_test_x")
    assert not allowed(True, "sk_live_x")
    assert not allowed(True, "")
    assert not allowed(False, "sk_test_x")
