"""
Bot Discord du Cercle : publie chaque candidature dans le salon privé de l'équipe.

API REST uniquement (jeton du bot dans l'en-tête `Authorization: Bot …`) : aucune
bibliothèque `discord.py`, aucune connexion gateway. Le bot n'a donc pas besoin
d'être « en ligne » et apparaît hors ligne dans le serveur — c'est normal.
Mise en place pas à pas : docs/notifications-recrutement.md.

Distinct de `app/services/discord.py`, qui gère la connexion des membres (OAuth2).
"""

import time
from collections.abc import Mapping
from typing import Any

import httpx

from app.core.config import settings
from app.models.application import ROLE_LABELS_FR

DISCORD_API = "https://discord.com/api/v10"
TIMEOUT_SECONDS = 10.0
USER_AGENT = "DiscordBot (https://github.com/ErwannLesech/le-cercle-website, 1.0)"
# Barre de couleur du message = accent principal du site (--color-accent-red, theme.css).
EMBED_COLOR = 0x8C1F28
# Discord répond 429 avec le délai à respecter : on réessaie une fois si l'attente est courte.
MAX_RETRY_WAIT_SECONDS = 5.0


class DiscordBotError(Exception):
    """Le message n'a pas pu être publié (jeton refusé, salon inaccessible, réseau…)."""


def is_configured() -> bool:
    # Les identifiants entrent dans une adresse d'API : uniquement des chiffres.
    return bool(settings.discord_bot_token and settings.discord_recruitment_channel_id.isdigit())


def build_message(application: Mapping[str, Any]) -> dict[str, Any]:
    """Corps de la requête Discord (un « embed » lisible, avec mention facultative d'un rôle)."""
    fields = [
        {"name": "Pseudo", "value": application["handle"], "inline": True},
        {"name": "Contact", "value": application["contact"], "inline": True},
    ]
    if application["link"]:
        fields.append({"name": "Lien", "value": application["link"], "inline": False})

    role_id = settings.discord_recruitment_role_id
    ping = role_id if role_id.isdigit() else None
    message: dict[str, Any] = {
        "embeds": [
            {
                "title": f"Nouvelle candidature — {ROLE_LABELS_FR[application['role_sought']]}",
                "description": application["motivation"],
                "color": EMBED_COLOR,
                "fields": fields,
                "footer": {"text": f"Candidature {str(application['id'])[:8]}"},
                "timestamp": application["created_at"].isoformat(),
            }
        ],
        # Le texte du candidat ne doit JAMAIS pouvoir mentionner @everyone ou un rôle :
        # seule la mention voulue (rôle du recrutement) est autorisée.
        "allowed_mentions": {"parse": [], "roles": [ping] if ping else []},
    }
    if ping:
        message["content"] = f"<@&{ping}>"
    return message


def _describe(response: httpx.Response) -> str:
    try:
        body = response.json()
        return f"HTTP {response.status_code} — {body.get('message')} (code {body.get('code')})"
    except (ValueError, AttributeError):
        return f"HTTP {response.status_code}"


def send_application(application: Mapping[str, Any], client: httpx.Client | None = None) -> None:
    """Publie la candidature dans le salon ; lève `DiscordBotError` en cas d'échec."""
    url = f"{DISCORD_API}/channels/{settings.discord_recruitment_channel_id}/messages"
    headers = {"Authorization": f"Bot {settings.discord_bot_token}", "User-Agent": USER_AGENT}
    payload = build_message(application)
    owns_client = client is None
    client = client or httpx.Client(timeout=TIMEOUT_SECONDS)
    try:
        response = client.post(url, json=payload, headers=headers)
        if response.status_code == httpx.codes.TOO_MANY_REQUESTS:
            wait = float(response.headers.get("Retry-After", MAX_RETRY_WAIT_SECONDS + 1))
            if wait <= MAX_RETRY_WAIT_SECONDS:
                time.sleep(wait)
                response = client.post(url, json=payload, headers=headers)
    except (httpx.HTTPError, ValueError) as error:
        raise DiscordBotError("Discord injoignable") from error
    finally:
        if owns_client:
            client.close()
    if not response.is_success:
        raise DiscordBotError(_describe(response))
