"""
Limiteur des appels Riot : c'est lui qui garantit qu'on ne dépasse jamais les
plafonds de la clé. Les tests utilisent une horloge et un « sommeil » simulés :
on vérifie les délais calculés, sans attendre réellement.
"""

import pytest

from app.core.config import settings
from app.core.rate_limiter import (
    RiotRateLimiter,
    WindowedLimiter,
    get_limiter,
    parse_windows,
)


class Clock:
    """Horloge manuelle ; `sleep` fait simplement avancer le temps."""

    def __init__(self) -> None:
        self.now = 1000.0
        self.slept: list[float] = []

    def __call__(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.slept.append(seconds)
        self.now += seconds


def limiter(*windows: tuple[int, float]) -> tuple[WindowedLimiter, Clock]:
    clock = Clock()
    return WindowedLimiter(windows, clock=clock, sleep=clock.sleep), clock


# --- Lecture des plafonds ---------------------------------------------------


def test_plafonds_lus_depuis_la_configuration() -> None:
    assert parse_windows("20/1,100/120") == ((20, 1.0), (100, 120.0))
    assert parse_windows(" 5/2 ") == ((5, 2.0),)


@pytest.mark.parametrize("value", ["", "n'importe quoi", "0/1", "20/0", "20"])
def test_plafond_illisible_retombe_sur_une_cle_de_developpement(value: str) -> None:
    assert parse_windows(value) == ((20, 1.0), (100, 120.0))


def test_plafond_illisible_ignore_sans_jeter_les_autres() -> None:
    assert parse_windows("20/1,cassé,100/120") == ((20, 1.0), (100, 120.0))


# --- Attente ----------------------------------------------------------------


def test_les_appels_sous_le_plafond_ne_font_pas_attendre() -> None:
    limit, clock = limiter((3, 1.0))
    assert [limit.acquire() for _ in range(3)] == [0.0, 0.0, 0.0]
    assert clock.slept == []


def test_le_plafond_atteint_fait_attendre_la_fin_de_la_fenetre() -> None:
    limit, clock = limiter((2, 10.0))
    limit.acquire()
    clock.now += 4
    limit.acquire()
    # Les deux appels tiennent la fenêtre : le suivant attend que le premier en sorte.
    assert limit.acquire() == pytest.approx(6.0)
    assert clock.slept == [pytest.approx(6.0)]


def test_les_fenetres_se_cumulent() -> None:
    """Plafonds d'une clé de développement : la fenêtre longue prend le relais."""
    limit, clock = limiter((20, 1.0), (100, 120.0))
    for _ in range(100):
        limit.acquire()
    # 100 appels passés : la fenêtre de 2 minutes est pleine, celle d'une seconde aussi.
    assert limit.acquire() > 0
    assert clock.now - 1000.0 == pytest.approx(120.0, abs=6.0)


def test_une_reponse_429_suspend_tous_les_appels() -> None:
    limit, clock = limiter((100, 1.0))
    limit.penalize(30)
    assert limit.acquire() == pytest.approx(30.0)
    assert clock.slept == [pytest.approx(30.0)]


def test_la_penalite_la_plus_longue_l_emporte() -> None:
    limit, _ = limiter((100, 1.0))
    limit.penalize(30)
    limit.penalize(5)  # une pénalité plus courte ne raccourcit pas l'attente
    assert limit.acquire() == pytest.approx(30.0)


def test_wait_time_ne_consomme_pas_d_appel() -> None:
    limit, _ = limiter((1, 10.0))
    assert limit.wait_time() == 0
    assert limit.wait_time() == 0  # toujours rien de consommé
    limit.acquire()
    assert limit.wait_time() == pytest.approx(10.0)


def test_etat_du_limiteur_pour_l_administration() -> None:
    limit, _ = limiter((5, 60.0))
    limit.acquire()
    limit.acquire()
    snapshot = limit.snapshot()
    assert snapshot["windows"] == [{"limit": 5, "seconds": 60.0, "used": 2}]
    assert snapshot["wait_seconds"] == 0


# --- Plafond global + plafond par route -------------------------------------


def test_le_plafond_d_une_route_s_ajoute_au_plafond_global() -> None:
    clock = Clock()
    riot = RiotRateLimiter(
        ((100, 1.0),), {"match-v5.match": ((1, 10.0),)}, clock=clock, sleep=clock.sleep
    )
    assert riot.acquire("match-v5.match") == 0
    # Une autre route n'est pas concernée par le plafond de match-v5.
    assert riot.acquire("league-v4.by-puuid") == 0
    assert riot.acquire("match-v5.match") == pytest.approx(10.0)


def test_un_seul_limiteur_partage_par_tout_le_processus(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "riot_rate_limits", "20/1,100/120")
    assert get_limiter() is get_limiter()
    # Changer les plafonds (configuration) reconstruit le limiteur.
    monkeypatch.setattr(settings, "riot_rate_limits", "10/1")
    assert get_limiter().snapshot()["app"]["windows"] == [{"limit": 10, "seconds": 1.0, "used": 0}]
