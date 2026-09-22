"""
Limiteur de débit des appels à l'API Riot Games (CLAUDE.md, contrainte n°1).

TOUT appel Riot passe par ici, sans exception : tâche périodique, bouton
« Actualiser » du site, script en ligne de commande. C'est la seule garantie
que le projet ne dépasse jamais les plafonds de la clé — un dépassement répété
peut coûter la clé elle-même.

Différence avec `app/core/request_limit.py` : celui-ci limite ce qui ENTRE
(formulaire public, bouton) et REFUSE au-delà du plafond ; celui-là limite ce
qui SORT vers Riot et ATTEND le droit d'appeler (`acquire` est bloquant). D'où
une synchronisation qui peut durer plusieurs minutes : c'est voulu.

Plafonds : `RIOT_RATE_LIMITS`, au format « nombre/secondes » séparés par des
virgules. Une clé de DÉVELOPPEMENT vaut 20 appels/s et 100 appels/2 min ; une
clé de production, bien plus — il suffira alors de changer la variable
d'environnement, sans toucher au code.

En mémoire, donc valable pour UN SEUL processus backend (cf. CLAUDE.md). Lancer
deux backends, ou un script pendant que le backend tourne, revient à doubler le
débit réel : à éviter tant que la clé est une clé de développement.
"""

import logging
import threading
import time
from collections import deque
from collections.abc import Callable, Mapping, Sequence
from typing import Any

from app.core.config import settings

logger = logging.getLogger("uvicorn.error")

# (nombre d'appels autorisés, durée de la fenêtre en secondes)
Window = tuple[int, float]

# Plafonds propres à certaines routes Riot, en plus du plafond global de la clé.
# Vide aujourd'hui : avec une clé de développement, le plafond global (100 appels
# / 2 min) est toujours atteint le premier. À renseigner le jour où une clé de
# production rend une route particulière limitante, par exemple :
#     METHOD_LIMITS = {"match-v5.matches": ((2000, 10.0),)}
METHOD_LIMITS: dict[str, tuple[Window, ...]] = {}

# Au-delà, on soupçonne une erreur de configuration plutôt qu'une vraie attente.
SUSPICIOUS_WAIT_SECONDS = 120.0


def parse_windows(text: str) -> tuple[Window, ...]:
    """
    « 20/1,100/120 » → ((20, 1.0), (100, 120.0)).

    Une valeur illisible n'arrête pas le backend : elle est signalée et ignorée.
    Si plus rien n'est exploitable, on retombe sur le plafond d'une clé de
    développement, le plus prudent.
    """
    windows: list[Window] = []
    for part in text.split(","):
        part = part.strip()
        if not part:
            continue
        try:
            calls, seconds = part.split("/")
            window = (int(calls), float(seconds))
        except ValueError:
            logger.warning("RIOT_RATE_LIMITS : « %s » illisible, plafond ignoré", part)
            continue
        if window[0] <= 0 or window[1] <= 0:
            logger.warning("RIOT_RATE_LIMITS : « %s » hors limites, plafond ignoré", part)
            continue
        windows.append(window)
    if not windows:
        logger.warning("RIOT_RATE_LIMITS inexploitable : plafonds d'une clé de développement")
        return ((20, 1.0), (100, 120.0))
    return tuple(windows)


class WindowedLimiter:
    """
    Plusieurs fenêtres glissantes simultanées, avec attente.

    `acquire()` ne rend la main qu'une fois l'appel autorisé, et le comptabilise
    au passage. L'attente se fait TOUJOURS hors du verrou : un thread qui patiente
    n'empêche pas les autres de calculer leur propre délai.
    """

    def __init__(
        self,
        windows: Sequence[Window],
        *,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self._windows = tuple(windows)
        self._span = max(seconds for _, seconds in self._windows)
        self._clock = clock
        self._sleep = sleep
        self._calls: deque[float] = deque()
        self._not_before = 0.0
        self._lock = threading.Lock()

    def _prune(self, now: float) -> None:
        while self._calls and self._calls[0] <= now - self._span:
            self._calls.popleft()

    def _delay(self, now: float) -> float:
        """Secondes à attendre avant le prochain appel autorisé (0 = tout de suite)."""
        self._prune(now)
        delay = max(0.0, self._not_before - now)
        for limit, seconds in self._windows:
            recent = [call for call in self._calls if call > now - seconds]
            if len(recent) >= limit:
                # Le plus ancien appel qui doit sortir de la fenêtre pour faire place.
                delay = max(delay, recent[len(recent) - limit] + seconds - now)
        return delay

    def wait_time(self) -> float:
        """Attente actuelle, sans réserver d'appel (affichage, diagnostic)."""
        with self._lock:
            return self._delay(self._clock())

    def acquire(self) -> float:
        """Attend le droit d'appeler, le comptabilise, et renvoie le temps attendu."""
        waited = 0.0
        while True:
            with self._lock:
                now = self._clock()
                delay = self._delay(now)
                if delay <= 0:
                    self._calls.append(now)
                    return waited
            if waited == 0 and delay >= SUSPICIOUS_WAIT_SECONDS:
                logger.info("Riot : appel différé de %.0f s (plafond atteint)", delay)
            self._sleep(delay)
            waited += delay

    def penalize(self, seconds: float) -> None:
        """
        Suspend les appels (réponse 429 de Riot, en-tête `Retry-After`).

        Riot a le dernier mot : même si nos compteurs disent que tout va bien,
        on attend le délai demandé.
        """
        with self._lock:
            self._not_before = max(self._not_before, self._clock() + max(0.0, seconds))

    def snapshot(self) -> dict[str, Any]:
        with self._lock:
            now = self._clock()
            self._prune(now)
            return {
                "windows": [
                    {
                        "limit": limit,
                        "seconds": seconds,
                        "used": len([c for c in self._calls if c > now - seconds]),
                    }
                    for limit, seconds in self._windows
                ],
                "wait_seconds": round(self._delay(now), 1),
            }


class RiotRateLimiter:
    """Plafond global de la clé, plus éventuellement un plafond par route."""

    def __init__(
        self,
        app_windows: Sequence[Window],
        method_windows: Mapping[str, Sequence[Window]] | None = None,
        *,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self._clock = clock
        self._sleep = sleep
        self._app = WindowedLimiter(app_windows, clock=clock, sleep=sleep)
        self._methods = {
            name: WindowedLimiter(windows, clock=clock, sleep=sleep)
            for name, windows in (method_windows or {}).items()
        }

    def acquire(self, method: str = "") -> float:
        """Attend le droit d'appeler `method` (nom de route Riot) et renvoie l'attente."""
        waited = self._app.acquire()
        limiter = self._methods.get(method)
        if limiter is not None:
            waited += limiter.acquire()
        return waited

    def penalize(self, seconds: float, method: str = "") -> None:
        self._app.penalize(seconds)
        limiter = self._methods.get(method)
        if limiter is not None:
            limiter.penalize(seconds)

    def wait_time(self, method: str = "") -> float:
        limiter = self._methods.get(method)
        return max(self._app.wait_time(), limiter.wait_time() if limiter else 0.0)

    def snapshot(self) -> dict[str, Any]:
        return {
            "app": self._app.snapshot(),
            "methods": {name: limiter.snapshot() for name, limiter in self._methods.items()},
        }


_lock = threading.Lock()
_limiter: tuple[str, RiotRateLimiter] | None = None


def get_limiter() -> RiotRateLimiter:
    """
    Le limiteur du processus — un seul, partagé par tous les appels Riot.

    Construit à la première utilisation (et non à l'import) pour que
    `RIOT_RATE_LIMITS` soit lu une fois la configuration chargée ; il est
    reconstruit si cette valeur change, ce dont les tests se servent.
    """
    global _limiter
    with _lock:
        if _limiter is None or _limiter[0] != settings.riot_rate_limits:
            _limiter = (
                settings.riot_rate_limits,
                RiotRateLimiter(parse_windows(settings.riot_rate_limits), METHOD_LIMITS),
            )
        return _limiter[1]
