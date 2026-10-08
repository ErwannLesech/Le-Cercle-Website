"""
Signale une nouvelle candidature à l'équipe : bot Discord ET email.

Appelé en tâche de fond après la réponse au visiteur : une panne d'un canal
(Discord, serveur mail) ne fait jamais échouer la candidature, qui est déjà
enregistrée en base, ni l'autre canal. Les échecs sont écrits dans les logs.
"""

import logging
from collections.abc import Callable, Mapping
from typing import Any

from app.services import discord_bot, mailer

# Logger d'uvicorn : ses messages apparaissent dans la sortie de `uvicorn`.
logger = logging.getLogger("uvicorn.error")

Channel = tuple[str, Callable[[], bool], Callable[[Mapping[str, Any]], None]]
CHANNELS: tuple[Channel, ...] = (
    ("Discord", discord_bot.is_configured, discord_bot.send_application),
    ("email", mailer.is_configured, mailer.send_application),
)


def notify_new_application(application: Mapping[str, Any]) -> None:
    reference = str(application["id"])[:8]
    active = 0
    for name, is_configured, send in CHANNELS:
        if not is_configured():
            continue
        active += 1
        try:
            send(application)
        except (discord_bot.DiscordBotError, mailer.MailError) as error:
            logger.warning("Candidature %s : notification %s échouée : %s", reference, name, error)
        except Exception:  # une notification ne doit jamais faire tomber la tâche
            logger.exception("Candidature %s : erreur inattendue (%s)", reference, name)
        else:
            logger.info("Candidature %s : équipe prévenue par %s", reference, name)
    if active == 0:
        logger.warning(
            "Candidature %s enregistrée, mais aucune notification n'est configurée "
            "(bot Discord, email) : elle n'est visible qu'en base.",
            reference,
        )


def notify_post_for_review(post: Mapping[str, Any]) -> None:
    """
    Signale à la modération une actualité de la communauté à confirmer (bot Discord seulement,
    salon et rôles facultatifs). Même règle que pour les candidatures : un échec n'est jamais
    remonté à l'auteur, déjà enregistré en base, il est seulement écrit dans les logs.
    """
    reference = str(post["id"])[:8]
    if not discord_bot.is_moderation_configured():
        logger.info("Actualité %s à confirmer : aucun salon de modération configuré.", reference)
        return
    try:
        discord_bot.send_post_for_review(post)
    except discord_bot.DiscordBotError as error:
        logger.warning("Actualité %s : notification Discord échouée : %s", reference, error)
    except Exception:  # une notification ne doit jamais faire tomber la tâche
        logger.exception("Actualité %s : erreur inattendue (Discord)", reference)
    else:
        logger.info("Actualité %s : modération prévenue par Discord", reference)
