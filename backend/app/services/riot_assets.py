"""
Images et libellés du jeu : icône de profil, champions, emblème de rang.

Ces ressources ne viennent PAS de l'API Riot mais de Data Dragon, le CDN public
de Riot : aucune clé, donc aucun quota, donc aucun passage par le limiteur
(`app/core/rate_limiter.py`) — c'est la seule exception, et elle ne touche pas
à l'API Riot.

Rien n'est stocké en base : on garde `profile_icon_id`, `champion_id` et
`champion_name`, et les adresses d'images sont fabriquées à la lecture. Le jour
où Riot change l'arborescence de son CDN, seul ce fichier bouge.

Data Dragon est versionné par patch. La version est rafraîchie par la
synchronisation (`refresh()`, une fois par jour au plus), jamais depuis une
requête du site : un affichage ne doit pas dépendre d'un CDN joignable. Tant
qu'aucune synchronisation n'a eu lieu, `FALLBACK_VERSION` sert de repli — une
version un peu ancienne affiche les images existantes, tout au plus pas celles
d'un champion sorti depuis.
"""

import logging
import threading
import time
from typing import Any

import httpx

logger = logging.getLogger("uvicorn.error")

DDRAGON = "https://ddragon.leagueoflegends.com"
# Emblèmes de rang : absents de Data Dragon, pris chez Community Dragon (miroir
# communautaire des ressources du client). `latest` suit les patchs tout seul.
COMMUNITY_DRAGON_CRESTS = (
    "https://raw.communitydragon.org/latest/plugins/rcp-fe-lol-static-assets"
    "/global/default/images/ranked-mini-crests"
)
# Repli tant que la version réelle n'a pas été récupérée (voir l'en-tête).
FALLBACK_VERSION = "14.24.1"
REFRESH_EVERY_SECONDS = 86_400
TIMEOUT_SECONDS = 10.0

_lock = threading.Lock()
_version = FALLBACK_VERSION
_champions: dict[int, str] = {}
_fetched_at = 0.0


def version() -> str:
    """Version Data Dragon connue (sans appel réseau)."""
    with _lock:
        return _version


def refresh(*, force: bool = False) -> str:
    """
    Récupère la version du patch et la liste des champions (une fois par jour).

    Ne lève jamais : un CDN injoignable laisse simplement les valeurs
    précédentes en place. Appelée par la synchronisation, pas par l'affichage.
    """
    global _version, _champions, _fetched_at
    with _lock:
        if not force and _fetched_at and time.monotonic() - _fetched_at < REFRESH_EVERY_SECONDS:
            return _version
    try:
        with httpx.Client(timeout=TIMEOUT_SECONDS) as client:
            latest = str(client.get(f"{DDRAGON}/api/versions.json").raise_for_status().json()[0])
            data = (
                client.get(f"{DDRAGON}/cdn/{latest}/data/fr_FR/champion.json")
                .raise_for_status()
                .json()["data"]
            )
        champions = {int(entry["key"]): str(entry["id"]) for entry in data.values()}
    except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError) as error:
        logger.warning("Data Dragon injoignable (%s) : version %s conservée", error, _version)
        return version()
    with _lock:
        _version, _champions, _fetched_at = latest, champions, time.monotonic()
        return _version


def champion_name(champion_id: int | None) -> str | None:
    """
    Nom technique du champion (« LeeSin ») depuis son identifiant numérique.

    Utile pour la partie en cours, où Riot n'envoie que l'identifiant ;
    l'historique, lui, contient déjà le nom.
    """
    if not champion_id:
        return None
    with _lock:
        return _champions.get(int(champion_id))


def profile_icon_url(icon_id: int | None) -> str | None:
    """Icône de profil du compte (l'avatar affiché dans le classement)."""
    if icon_id is None:
        return None
    return f"{DDRAGON}/cdn/{version()}/img/profileicon/{icon_id}.png"


def champion_icon_url(name: str | None) -> str | None:
    """Vignette carrée d'un champion, depuis son nom technique."""
    if not name:
        return None
    return f"{DDRAGON}/cdn/{version()}/img/champion/{name}.png"


def rank_emblem_url(tier: str | None) -> str | None:
    """Emblème du rang (le « logo » affiché à côté du palier). None si non classé."""
    if not tier or tier.upper() == "UNRANKED":
        return None
    return f"{COMMUNITY_DRAGON_CRESTS}/{tier.lower()}.svg"


def snapshot() -> dict[str, Any]:
    with _lock:
        return {"version": _version, "champions": len(_champions), "fetched": bool(_fetched_at)}
