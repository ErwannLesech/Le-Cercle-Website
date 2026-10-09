"""
Bot Discord du Cercle : publie chaque candidature dans le salon privé de l'équipe, et chaque
actualité de la communauté à confirmer dans le salon de modération (décision développeur du
2026-10-07, à valider avec le client).

API REST uniquement (jeton du bot dans l'en-tête `Authorization: Bot …`) : aucune
bibliothèque `discord.py`, aucune connexion gateway. Le bot n'a donc pas besoin
d'être « en ligne » et apparaît hors ligne dans le serveur - c'est normal.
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

# Pictogramme du poste visé dans le message (lecture rapide dans le salon).
ROLE_EMOJIS: dict[str, str] = {
    "player": "🎮",
    "coach": "🧠",
    "analyst": "📊",
    "manager": "📋",
    "staff": "🏛️",
    "community_manager": "💬",
    "creator": "🎥",
    "design_video": "🎨",
    "other": "✦",
}


class DiscordBotError(Exception):
    """Le message n'a pas pu être publié (jeton refusé, salon inaccessible, réseau…)."""


def is_configured() -> bool:
    # Les identifiants entrent dans une adresse d'API : uniquement des chiffres.
    return bool(settings.discord_bot_token and settings.discord_recruitment_channel_id.isdigit())


def _quote(text: str) -> str:
    """Le texte du candidat en citation : il se distingue nettement de la mise en forme du bot."""
    return "\n".join(f"> {line}" if line.strip() else ">" for line in text.splitlines())


def build_message(application: Mapping[str, Any]) -> dict[str, Any]:
    """
    Corps de la requête Discord : un « embed » aux couleurs du site, précédé de la
    mention des rôles du recrutement (chef recruteur, recruteur) s'ils sont configurés.
    """
    role = application["role_sought"]
    fields = [
        {
            "name": "Poste visé",
            "value": f"{ROLE_EMOJIS.get(role, '✦')} {ROLE_LABELS_FR[role]}",
            "inline": True,
        },
        {"name": "Pseudo", "value": application["handle"], "inline": True},
        {"name": "Contact", "value": application["contact"], "inline": True},
    ]
    if application["link"]:
        fields.append({"name": "Lien", "value": application["link"], "inline": False})

    pings = settings.recruitment_role_ids
    message: dict[str, Any] = {
        "embeds": [
            {
                "author": {"name": "LE CERCLE · RECRUTEMENT"},
                "title": f"Nouvelle candidature - {ROLE_LABELS_FR[role]}",
                "description": _quote(application["motivation"]),
                "color": EMBED_COLOR,
                "fields": fields,
                "footer": {"text": f"Candidature {str(application['id'])[:8]}"},
                "timestamp": application["created_at"].isoformat(),
            }
        ],
        # Le texte du candidat ne doit JAMAIS pouvoir mentionner @everyone ou un rôle :
        # seules les mentions voulues (rôles du recrutement) sont autorisées.
        "allowed_mentions": {"parse": [], "roles": pings},
    }
    if pings:
        mentions = " ".join(f"<@&{role_id}>" for role_id in pings)
        message["content"] = f"{mentions} - nouvelle candidature à examiner."
    return message


def _describe(response: httpx.Response) -> str:
    try:
        body = response.json()
        return f"HTTP {response.status_code} - {body.get('message')} (code {body.get('code')})"
    except (ValueError, AttributeError):
        return f"HTTP {response.status_code}"


def _post(channel_id: str, payload: dict[str, Any], client: httpx.Client | None) -> None:
    """Publie un message dans un salon ; lève `DiscordBotError` en cas d'échec."""
    url = f"{DISCORD_API}/channels/{channel_id}/messages"
    headers = {"Authorization": f"Bot {settings.discord_bot_token}", "User-Agent": USER_AGENT}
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


def send_application(application: Mapping[str, Any], client: httpx.Client | None = None) -> None:
    """Publie la candidature dans le salon ; lève `DiscordBotError` en cas d'échec."""
    _post(settings.discord_recruitment_channel_id, build_message(application), client)


# --- Actualités de la communauté à confirmer ---------------------------------------


def is_moderation_configured() -> bool:
    return bool(settings.discord_bot_token and settings.discord_moderation_channel_id.isdigit())


def build_moderation_message(post: Mapping[str, Any]) -> dict[str, Any]:
    """
    Message « actualité à confirmer » : titre, auteur, extrait (en citation, jamais interprété)
    et lien direct vers la modération du site, précédé des rôles à mentionner s'il y en a.
    """
    pings = settings.moderation_role_ids
    fields = [
        {"name": "Auteur", "value": post["author"] or "Compte supprimé", "inline": True},
        {
            "name": "Format",
            "value": "Vidéo" if post["format"] == "video" else "Article",
            "inline": True,
        },
    ]
    if post["category"]:
        fields.append({"name": "Catégorie", "value": post["category"], "inline": True})
    embed: dict[str, Any] = {
        "author": {"name": "LE CERCLE · ACTUALITÉS"},
        "title": post["title"][:256],
        "description": _quote((post["excerpt"] or post["body"])[:400]),
        "color": EMBED_COLOR,
        "fields": fields,
        "footer": {"text": f"Actualité de la communauté {str(post['id'])[:8]}"},
    }
    site = settings.public_site_url
    if site:
        embed["url"] = f"{site}/admin/actualites/{post['id']}"
    message: dict[str, Any] = {
        "embeds": [embed],
        # Comme pour les candidatures : le texte de l'auteur ne peut jamais mentionner
        # @everyone ni un rôle, seuls les rôles voulus sont autorisés.
        "allowed_mentions": {"parse": [], "roles": pings},
    }
    if pings:
        mentions = " ".join(f"<@&{role_id}>" for role_id in pings)
        message["content"] = f"{mentions} - une actualité de la communauté attend confirmation."
    return message


def send_post_for_review(post: Mapping[str, Any], client: httpx.Client | None = None) -> None:
    """Prévient la modération ; lève `DiscordBotError` en cas d'échec."""
    _post(settings.discord_moderation_channel_id, build_moderation_message(post), client)
