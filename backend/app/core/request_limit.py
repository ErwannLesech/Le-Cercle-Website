"""
Limiteur de débit en mémoire (fenêtre glissante) pour les routes publiques.

Sert au formulaire de recrutement, ouvert à tout le monde : sans plafond, un
script pourrait inonder la base, la boîte mail et le salon Discord de l'équipe.
(Sans rapport avec le limiteur des appels vers l'API Riot, prévu dans
`app/core/rate_limiter.py` — cf. CLAUDE.md, contrainte n°1.)

En mémoire : un seul processus backend (cf. CLAUDE.md), donc pas de Redis. Un
redémarrage remet les compteurs à zéro, ce qui est acceptable ici.
"""

import threading
import time
from collections import deque
from collections.abc import Callable

# Au-delà, on purge les clés dont toutes les entrées ont expiré (mémoire bornée).
PRUNE_ABOVE_KEYS = 10_000


class SlidingWindowLimiter:
    def __init__(self, window_seconds: float, clock: Callable[[], float] = time.monotonic) -> None:
        self._window = window_seconds
        self._clock = clock
        self._events: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def allow(self, key: str, limit: int) -> bool:
        """Enregistre une tentative pour `key` et dit si elle passe. Un refus n'est pas compté."""
        now = self._clock()
        with self._lock:
            if len(self._events) > PRUNE_ABOVE_KEYS:
                self._prune(now)
            events = self._events.setdefault(key, deque())
            while events and events[0] <= now - self._window:
                events.popleft()
            if len(events) >= limit:
                return False
            events.append(now)
            return True

    def reset(self) -> None:
        with self._lock:
            self._events.clear()

    def _prune(self, now: float) -> None:
        for key in [
            k
            for k, events in self._events.items()
            if not events or events[-1] <= now - self._window
        ]:
            del self._events[key]
