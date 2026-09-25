"""
Client HTTP de l'API Riot Games — la seule porte de sortie vers Riot.

Aucun autre module n'appelle Riot directement : tout passe par ici, et donc par
le limiteur de débit (`app/core/rate_limiter.py`, CLAUDE.md contrainte n°1).
`acquire()` est bloquant : un appel peut attendre plusieurs secondes, voire
plusieurs minutes avec une clé de développement. C'est pourquoi ces fonctions ne
sont jamais appelées pendant le rendu d'une page (cf. app/services/riot_queue.py).

Ce module ne touche pas à la base : il renvoie les données telles que Riot les
envoie. Leur interprétation et leur enregistrement sont dans
`app/services/riot_refresh.py`.

Clé : variable d'environnement `RIOT_API_KEY`, jamais en dur (DAT §3.3). Le
projet tourne aujourd'hui avec une clé de DÉVELOPPEMENT, qui expire toutes les
24 heures : une réponse 401/403 signifie le plus souvent « clé à renouveler sur
developer.riotgames.com », pas un bug.

Routage : deux familles d'adresses.
- par plateforme (euw1, eun1…) : summoner-v4, league-v4, spectator-v5 ;
- par région (europe, americas, asia, sea) : account-v1, match-v5.
"""

import logging
import time
from typing import Any
from urllib.parse import quote

import httpx

from app.core.config import settings
from app.core.rate_limiter import get_limiter

logger = logging.getLogger("uvicorn.error")

TIMEOUT_SECONDS = 10.0
# Une erreur passagère (429, panne momentanée de Riot) ne doit pas faire échouer
# toute une synchronisation.
MAX_ATTEMPTS = 3
RETRY_BACKOFF_SECONDS = (1.0, 3.0)
# Sécurité : on n'attend jamais plus que ça sur un `Retry-After` incohérent.
MAX_RETRY_AFTER_SECONDS = 120.0
# Valeur laissée par .env.example : elle ne compte pas comme une clé réelle.
PLACEHOLDER = "changeme"

# Région d'API de chaque plateforme (account-v1, match-v5).
PLATFORM_REGIONS: dict[str, str] = {
    "euw1": "europe",
    "eun1": "europe",
    "tr1": "europe",
    "ru": "europe",
    "me1": "europe",
    "na1": "americas",
    "br1": "americas",
    "la1": "americas",
    "la2": "americas",
    "kr": "asia",
    "jp1": "asia",
    "oc1": "sea",
    "ph2": "sea",
    "sg2": "sea",
    "th2": "sea",
    "tw2": "sea",
    "vn2": "sea",
}
DEFAULT_REGION = "europe"


class RiotError(Exception):
    """Riot a refusé la demande, ou n'est pas joignable."""


class RiotNotFound(RiotError):
    """La ressource n'existe pas (Riot ID inconnu, aucune partie en cours…)."""


class RiotAuthError(RiotError):
    """Clé absente, invalide ou expirée (une clé de développement dure 24 h)."""


class RiotUnavailable(RiotError):
    """Riot est indisponible ou trop lent, après plusieurs tentatives."""


def is_configured() -> bool:
    """Vrai si une clé est renseignée (sa validité, elle, n'est connue qu'à l'usage)."""
    key = settings.riot_api_key.strip()
    return bool(key) and key != PLACEHOLDER


def platform_of(platform: str | None) -> str:
    return (platform or settings.riot_platform).lower()


def region_of(platform: str | None) -> str:
    """Région d'API (« europe ») de la plateforme (« euw1 »)."""
    return PLATFORM_REGIONS.get(platform_of(platform), DEFAULT_REGION)


def _host(subdomain: str) -> str:
    return f"https://{subdomain}.api.riotgames.com"


def _session() -> httpx.Client:
    """Client HTTP d'un appel (remplacé par un transport simulé dans les tests)."""
    return httpx.Client(timeout=TIMEOUT_SECONDS)


def _retry_after(response: httpx.Response) -> float:
    try:
        seconds = float(response.headers.get("Retry-After", ""))
    except ValueError:
        seconds = 1.0
    return min(max(seconds, 1.0), MAX_RETRY_AFTER_SECONDS)


def _get(subdomain: str, path: str, *, method: str, params: dict[str, Any] | None = None) -> Any:
    """
    Un appel GET à Riot, précédé de l'attente imposée par le limiteur.

    `method` est le nom de la route (« match-v5.ids ») : il sert au limiteur et
    aux journaux, pas à l'URL.
    """
    if not is_configured():
        raise RiotAuthError("Aucune clé Riot configurée (RIOT_API_KEY)")
    limiter = get_limiter()
    url = f"{_host(subdomain)}{path}"
    headers = {"X-Riot-Token": settings.riot_api_key}
    last_error: Exception | None = None

    for attempt in range(MAX_ATTEMPTS):
        limiter.acquire(method)
        try:
            with _session() as client:
                response = client.get(url, params=params, headers=headers)
        except httpx.HTTPError as error:  # réseau coupé, délai dépassé…
            last_error = error
            logger.warning("Riot %s injoignable (%s)", method, error)
        else:
            if response.is_success:
                try:
                    return response.json()
                except ValueError as error:
                    raise RiotError(f"Riot {method} : réponse illisible") from error
            if response.status_code == httpx.codes.NOT_FOUND:
                raise RiotNotFound(f"Riot {method} : ressource introuvable")
            if response.status_code in (httpx.codes.UNAUTHORIZED, httpx.codes.FORBIDDEN):
                raise RiotAuthError(
                    f"Clé Riot refusée (HTTP {response.status_code}) : clé absente, invalide "
                    "ou expirée — une clé de développement est à renouveler chaque jour."
                )
            if response.status_code == httpx.codes.TOO_MANY_REQUESTS:
                # Riot a le dernier mot : on suspend TOUS les appels le temps demandé.
                delay = _retry_after(response)
                limiter.penalize(delay, method)
                last_error = RiotError(f"Riot {method} : plafond atteint")
                logger.warning("Riot %s : 429, appels suspendus %.0f s", method, delay)
                continue
            if response.status_code >= httpx.codes.INTERNAL_SERVER_ERROR:
                last_error = RiotError(f"Riot {method} : HTTP {response.status_code}")
                logger.warning("Riot %s : HTTP %s", method, response.status_code)
            else:
                raise RiotError(f"Riot {method} : HTTP {response.status_code}")
        if attempt < len(RETRY_BACKOFF_SECONDS):
            time.sleep(RETRY_BACKOFF_SECONDS[attempt])

    raise RiotUnavailable(
        f"Riot {method} : échec après {MAX_ATTEMPTS} tentatives"
    ) from last_error


# --- Compte (account-v1, par région) ---


def find_account(game_name: str, tag_line: str, *, platform: str | None = None) -> dict[str, Any]:
    """Compte Riot depuis un Riot ID. `RiotNotFound` si le Riot ID n'existe pas."""
    return _get(
        region_of(platform),
        f"/riot/account/v1/accounts/by-riot-id/{quote(game_name, safe='')}"
        f"/{quote(tag_line, safe='')}",
        method="account-v1.by-riot-id",
    )


def account_by_puuid(puuid: str, *, platform: str | None = None) -> dict[str, Any]:
    """Riot ID actuel d'un compte : il change quand le joueur le renomme."""
    return _get(
        region_of(platform),
        f"/riot/account/v1/accounts/by-puuid/{puuid}",
        method="account-v1.by-puuid",
    )


# --- Invocateur et rangs (par plateforme) ---


def summoner(puuid: str, *, platform: str | None = None) -> dict[str, Any]:
    """Icône de profil et niveau (summoner-v4)."""
    return _get(
        platform_of(platform),
        f"/lol/summoner/v4/summoners/by-puuid/{puuid}",
        method="summoner-v4.by-puuid",
    )


def top_masteries(
    puuid: str, *, count: int = 3, platform: str | None = None
) -> list[dict[str, Any]]:
    """Champions les plus maîtrisés du compte, par points de maîtrise (champion-mastery-v4)."""
    data = _get(
        platform_of(platform),
        f"/lol/champion-mastery/v4/champion-masteries/by-puuid/{puuid}/top",
        method="champion-mastery-v4.top",
        params={"count": count},
    )
    return list(data) if isinstance(data, list) else []


def league_entries(puuid: str, *, platform: str | None = None) -> list[dict[str, Any]]:
    """
    Rangs du compte, TOUTES files classées confondues (league-v4).

    Un seul appel renvoie la SoloQ et la Flex : d'où le choix d'enregistrer les
    deux (cf. table `riot_ranks`). Liste vide = compte non classé cette saison.
    """
    data = _get(
        platform_of(platform),
        f"/lol/league/v4/entries/by-puuid/{puuid}",
        method="league-v4.by-puuid",
    )
    return list(data) if isinstance(data, list) else []


# --- Partie en cours (spectator-v5) ---


def active_game(puuid: str, *, platform: str | None = None) -> dict[str, Any] | None:
    """Partie en cours, ou None si le joueur ne joue pas (Riot répond 404)."""
    try:
        return _get(
            platform_of(platform),
            f"/lol/spectator/v5/active-games/by-summoner/{puuid}",
            method="spectator-v5.active-games",
        )
    except RiotNotFound:
        return None


# --- Historique (match-v5, par région) ---


def match_ids(
    puuid: str,
    *,
    platform: str | None = None,
    count: int = 10,
    start: int = 0,
    queue: int | None = None,
    match_type: str | None = None,
) -> list[str]:
    """
    Identifiants des parties récentes, de la plus récente à la plus ancienne.

    `queue` filtre sur une file précise (420 = SoloQ, 440 = Flex) ; sans filtre,
    on récupère l'historique toutes files confondues, comme sur le profil du jeu.
    """
    params: dict[str, Any] = {"start": start, "count": count}
    if queue is not None:
        params["queue"] = queue
    if match_type is not None:
        params["type"] = match_type
    data = _get(
        region_of(platform),
        f"/lol/match/v5/matches/by-puuid/{puuid}/ids",
        method="match-v5.ids",
        params=params,
    )
    return [str(match_id) for match_id in data] if isinstance(data, list) else []


def match(match_id: str, *, platform: str | None = None) -> dict[str, Any]:
    """Détail d'une partie (participants, durée, résultat)."""
    return _get(
        region_of(platform),
        f"/lol/match/v5/matches/{match_id}",
        method="match-v5.match",
    )
