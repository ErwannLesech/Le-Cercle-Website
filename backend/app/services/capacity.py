"""
Seuil de sécurité du classement : nombre maximal de comptes Riot, et alerte quand on s'en approche.

Chaque compte au classement coûte des appels Riot (budget documenté dans `docs/joueurs-riot.md`)
et des lignes en base : un afflux soudain (communauté qui s'emballe, abus du `/lier`) ne doit pas
pouvoir saturer le quota de la clé ni la base. Le seuil (`LADDER_MAX_ACCOUNTS`) ne bloque que les
liaisons en self-service (page Compte, `/lier`) : l'administration n'est jamais refusée, mais
déclenche la même alerte. Pour débloquer : relever la valeur, redémarrer le backend.

Alerte : un message dans le salon de modération du bot Discord (`discord_bot.send_capacity_alert`)
quand le classement passe le palier d'alerte (`LADDER_ALERT_PERCENT`), puis quand il est plein.
Un message par franchissement de palier, pas un par inscription : le dernier palier annoncé est
gardé en mémoire du processus (un redémarrage à seuil dépassé le ré-annoncera une fois).
"""

import logging
import math
import threading

import psycopg

from app.core.config import settings
from app.services import discord_bot

logger = logging.getLogger("uvicorn.error")

LEVEL_OK = 0
LEVEL_WARNING = 1
LEVEL_FULL = 2

FULL_MESSAGE = (
    "Le classement a atteint sa capacité maximale : les nouvelles liaisons de compte sont "
    "suspendues pour le moment. Réessaie plus tard."
)

_lock = threading.Lock()
_announced_level = LEVEL_OK


def ladder_count(conn: psycopg.Connection) -> int:
    """Comptes Riot enregistrés, visibles ou non : tous sont rafraîchis, donc tous coûtent."""
    row = conn.execute("SELECT count(*) AS n FROM riot_accounts").fetchone()
    return row["n"] if row else 0


def limit() -> int:
    """Seuil configuré ; 0 (ou moins) = pas de seuil."""
    return max(settings.ladder_max_accounts, 0)


def level_for(count: int) -> int:
    maximum = limit()
    if maximum == 0:
        return LEVEL_OK
    if count >= maximum:
        return LEVEL_FULL
    percent = min(max(settings.ladder_alert_percent, 1), 100)
    return LEVEL_WARNING if count >= math.ceil(maximum * percent / 100) else LEVEL_OK


def has_room(conn: psycopg.Connection) -> bool:
    """Vrai tant qu'une liaison en self-service de plus tient sous le seuil."""
    maximum = limit()
    return maximum == 0 or ladder_count(conn) < maximum


def report(count: int) -> None:
    """
    Annonce le franchissement d'un palier (Discord + logs). Sans effet si le palier est déjà
    annoncé ; redescendre sous un palier le « réarme ». Ne lève jamais : une panne de Discord
    ne doit ni faire échouer la liaison déjà faite, ni cacher le refus à la personne.
    """
    global _announced_level
    level = level_for(count)
    with _lock:
        previous, _announced_level = _announced_level, level
    if level <= previous:
        return
    maximum = limit()
    logger.warning(
        "Classement : %d comptes sur %d, %s.",
        count,
        maximum,
        "seuil atteint, liaisons en self-service suspendues"
        if level == LEVEL_FULL
        else "palier d'alerte franchi",
    )
    if not discord_bot.is_moderation_configured():
        return
    try:
        discord_bot.send_capacity_alert(full=level == LEVEL_FULL, count=count, limit=maximum)
    except discord_bot.DiscordBotError as error:
        logger.warning("Classement : alerte Discord échouée : %s", error)
    except Exception:  # une alerte ne doit jamais faire tomber la requête
        logger.exception("Classement : erreur inattendue pendant l'alerte Discord")
