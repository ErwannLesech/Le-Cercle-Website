import pytest

from app.core import request_limit
from app.core.request_limit import SlidingWindowLimiter


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def test_plafond_par_cle_puis_reprise_apres_la_fenetre() -> None:
    clock = Clock()
    limiter = SlidingWindowLimiter(60, clock)
    assert [limiter.allow("a", 2) for _ in range(3)] == [True, True, False]
    assert limiter.allow("b", 2)  # une autre clé n'est pas affectée

    clock.now += 59
    assert not limiter.allow("a", 2)
    clock.now += 2  # les deux premières tentatives sont sorties de la fenêtre
    assert limiter.allow("a", 2)


def test_un_refus_n_est_pas_compte() -> None:
    clock = Clock()
    limiter = SlidingWindowLimiter(60, clock)
    limiter.allow("a", 1)
    for _ in range(10):  # une IP qui insiste ne prolonge pas son propre blocage
        clock.now += 5
        assert not limiter.allow("a", 1)
    clock.now += 11
    assert limiter.allow("a", 1)


def test_le_plafond_est_relu_a_chaque_appel() -> None:
    limiter = SlidingWindowLimiter(60, Clock())
    assert limiter.allow("a", 1)
    assert not limiter.allow("a", 1)
    assert limiter.allow("a", 2)  # réglage relevé sans redémarrer


def test_les_cles_expirees_sont_purgees(monkeypatch: pytest.MonkeyPatch) -> None:
    clock = Clock()
    monkeypatch.setattr(request_limit, "PRUNE_ABOVE_KEYS", 3)
    limiter = SlidingWindowLimiter(60, clock)
    for index in range(5):
        limiter.allow(f"ip{index}", 1)
    clock.now += 120
    limiter.allow("nouvelle", 1)
    assert list(limiter._events) == ["nouvelle"]


def test_reinitialisation() -> None:
    limiter = SlidingWindowLimiter(60, Clock())
    limiter.allow("a", 1)
    limiter.reset()
    assert limiter.allow("a", 1)
