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


def _post(
    channel_id: str,
    payload: dict[str, Any],
    client: httpx.Client | None,
    token: str | None = None,
) -> None:
    """Publie un message dans un salon (avec le jeton du bot de recrutement par défaut)."""
    url = f"{DISCORD_API}/channels/{channel_id}/messages"
    headers = {
        "Authorization": f"Bot {token or settings.discord_bot_token}",
        "User-Agent": USER_AGENT,
    }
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


# --- Seuil de sécurité du classement ------------------------------------------------


def build_capacity_message(*, full: bool, count: int, limit: int) -> dict[str, Any]:
    """
    Message « le classement se remplit » (seuil d'alerte) ou « le classement est plein » (seuil
    atteint), qui mentionne les administrateurs principaux (`ADMIN_DISCORD_IDS`) et personne d'autre.
    """
    admins = sorted(i for i in settings.admin_discord_id_set if i.isdigit())
    if full:
        title = "Classement plein : nouvelles liaisons suspendues"
        description = (
            f"Le classement compte **{count}** comptes sur **{limit}**. Les liaisons en "
            "self-service (page Compte, `/lier`) sont refusées jusqu'à ce que le seuil soit relevé "
            "(`LADDER_MAX_ACCOUNTS`) ou que des comptes soient retirés."
        )
    else:
        title = "Le classement approche de son seuil"
        description = (
            f"Le classement compte **{count}** comptes sur **{limit}**. Au-delà, les liaisons en "
            "self-service seront refusées (`LADDER_MAX_ACCOUNTS`)."
        )
    embed: dict[str, Any] = {
        "author": {"name": "LE CERCLE · CLASSEMENT"},
        "title": title,
        "description": description,
        "color": EMBED_COLOR,
        "fields": [{"name": "Comptes", "value": f"{count} / {limit}", "inline": True}],
    }
    site = settings.public_site_url
    if site:
        embed["url"] = f"{site}/admin/joueurs"
    message: dict[str, Any] = {
        "embeds": [embed],
        "allowed_mentions": {"parse": [], "users": admins},
    }
    if admins:
        message["content"] = " ".join(f"<@{discord_id}>" for discord_id in admins)
    return message


def send_capacity_alert(
    *, full: bool, count: int, limit: int, client: httpx.Client | None = None
) -> None:
    """Prévient les administrateurs ; lève `DiscordBotError` en cas d'échec."""
    message = build_capacity_message(full=full, count=count, limit=limit)
    _post(settings.discord_moderation_channel_id, message, client)


# --- Annonce d'une actualité publiée ------------------------------------------------
# Faite par le bot du classement (« Le Cercle »), pas par celui du recrutement.

NEWS_EXCERPT_LENGTH = 300


def is_news_configured() -> bool:
    """Jeton du bot, salon et adresse du site (sans elle, l'annonce n'aurait aucun lien)."""
    return bool(
        settings.discord_ladder_bot_token
        and settings.discord_news_channel_id.isdigit()
        and settings.public_site_url
    )


def _absolute(url: str | None) -> str | None:
    """Les images importées sur le site sont servies en chemin relatif (`/media/…`)."""
    if not url:
        return None
    return f"{settings.public_site_url}{url}" if url.startswith("/") else url


def build_news_message(post: Mapping[str, Any]) -> dict[str, Any]:
    """
    Annonce d'une actualité : titre cliquable vers la page publique, extrait en citation (jamais
    interprété) et image de couverture (ou vignette de la vidéo). Les actualités de la communauté
    signent leur auteur, comme sur le site ; celles de l'équipe restent anonymes.
    """
    pings = settings.news_role_ids
    fields = []
    if post["category"]:
        fields.append({"name": "Catégorie", "value": post["category"], "inline": True})
    if post["format"] == "video":
        fields.append({"name": "Format", "value": "Vidéo", "inline": True})
    if post["source"] == "community" and post["author"]:
        fields.append({"name": "Par", "value": post["author"], "inline": True})
    embed: dict[str, Any] = {
        "author": {"name": "LE CERCLE · ACTUALITÉS"},
        "title": post["title"][:256],
        "url": f"{settings.public_site_url}/actualites/{post['slug']}",
        "color": EMBED_COLOR,
        "fields": fields,
    }
    summary = post["excerpt"] or post["body"][:NEWS_EXCERPT_LENGTH]
    if summary:
        embed["description"] = _quote(summary[:NEWS_EXCERPT_LENGTH])
    image = _absolute(post["cover_url"] or post["video_thumbnail_url"])
    if image:
        embed["image"] = {"url": image}
    if post["published_at"]:
        embed["timestamp"] = post["published_at"].isoformat()
    message: dict[str, Any] = {
        "embeds": [embed],
        "allowed_mentions": {"parse": [], "roles": pings},
    }
    if pings:
        message["content"] = " ".join(f"<@&{role_id}>" for role_id in pings)
    return message


def send_news(post: Mapping[str, Any], client: httpx.Client | None = None) -> None:
    """Annonce l'actualité dans le salon ; lève `DiscordBotError` en cas d'échec."""
    _post(
        settings.discord_news_channel_id,
        build_news_message(post),
        client,
        token=settings.discord_ladder_bot_token,
    )
