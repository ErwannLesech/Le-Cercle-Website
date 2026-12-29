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

import re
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

# Aperçu du texte dans l'annonce : de quoi donner envie, pas l'article entier (Discord accepte
# 4096 caractères par description, mais un message trop long ne se lit plus).
NEWS_BODY_LENGTH = 1000
# Ancre du bloc « Un like ? » en fin d'article (frontend/src/components/news/PostLike.tsx).
LIKE_ANCHOR = "#like"

_IMAGE_LINE = re.compile(r"^\s*!\[[^\]]*\]\([^)]*\)\s*$")
_INLINE_IMAGE = re.compile(r"!\[[^\]]*\]\([^)]*\)")
_RULE = re.compile(r"^\s*([-*_])(\s*\1){2,}\s*$")
_TABLE_SEPARATOR = re.compile(r"^\s*\|?[\s:|-]*-{3,}[\s:|-]*\|?\s*$")
_INTERNAL_LINK = re.compile(r"\]\((/(?!/)[^)\s]*)\)")


def missing_news_settings() -> list[str]:
    """Réglages manquants pour l'annonce d'une actualité (jeton du bot, salon, adresse du site)."""
    missing = []
    if not settings.discord_ladder_bot_token:
        missing.append("DISCORD_LADDER_BOT_TOKEN")
    if not settings.discord_news_channel_id.isdigit():
        missing.append("DISCORD_NEWS_CHANNEL_ID")
    if not settings.public_site_url:
        missing.append("SITE_URL")
    return missing


def is_news_configured() -> bool:
    """Jeton du bot, salon et adresse du site (sans elle, l'annonce n'aurait aucun lien)."""
    return not missing_news_settings()


def _absolute(url: str | None) -> str | None:
    """Les images importées sur le site sont servies en chemin relatif (`/media/…`)."""
    if not url:
        return None
    return f"{settings.public_site_url}{url}" if url.startswith("/") else url


def markdown_preview(text: str, limit: int = NEWS_BODY_LENGTH) -> tuple[str, bool]:
    """
    Aperçu d'un texte du site pour Discord, et s'il a été coupé. Le markdown du site (titres,
    listes, citations, gras, italique, liens) est compris tel quel par Discord ; restent à
    adapter ce qu'il n'affiche pas : images (retirées), tableaux (une ligne par rangée), filets
    (retirés) et liens internes (rendus absolus). La coupe se fait en fin de paragraphe, puis de
    ligne, pour ne pas laisser une mise en forme ouverte.
    """
    lines: list[str] = []
    for line in text.replace("\r\n", "\n").split("\n"):
        if _IMAGE_LINE.match(line) or _RULE.match(line) or _TABLE_SEPARATOR.match(line):
            continue
        if line.lstrip().startswith("|"):
            cells = [cell.strip() for cell in line.strip().strip("|").split("|")]
            line = "• " + " · ".join(cell for cell in cells if cell)
        line = _INTERNAL_LINK.sub(lambda m: f"]({settings.public_site_url}{m.group(1)})", line)
        lines.append(_INLINE_IMAGE.sub("", line).rstrip())
    cleaned = re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()
    if len(cleaned) <= limit:
        return cleaned, False
    head = cleaned[:limit]
    for separator in ("\n\n", "\n"):
        cut = head.rfind(separator)
        if cut >= limit // 3:
            return head[:cut].rstrip() + " …", True
    head = head.rsplit(" ", 1)[0].rstrip()
    if head.count("**") % 2:  # gras ouvert par la coupe
        head += "**"
    return head + " …", True


def build_news_message(post: Mapping[str, Any]) -> dict[str, Any]:
    """
    Annonce d'une actualité : l'image en grand, le titre cliquable, le début du texte en markdown,
    puis deux boutons (lire l'article, l'aimer) et une invitation à laisser un like.
    Les actualités de la communauté signent leur auteur, comme sur le site ; celles de l'équipe
    restent anonymes.
    """
    pings = settings.news_role_ids
    url = f"{settings.public_site_url}/actualites/{post['slug']}"
    like_url = f"{url}{LIKE_ANCHOR}"
    fields = []
    if post["format"] == "video":
        fields.append({"name": "Format", "value": "Vidéo", "inline": True})
    if post["source"] == "community" and post["author"]:
        fields.append({"name": "Par", "value": post["author"], "inline": True})
    fields.append(
        {
            "name": "❤️ Un like fait plaisir",
            "value": f"L'article t'a plu ? [Laisse-lui un like]({like_url}) en un clic.",
            "inline": False,
        }
    )
    description, truncated = markdown_preview(post["body"] or post["excerpt"] or "")
    if truncated:
        description += f"\n\n**[Lire la suite sur le site →]({url})**"
    if post["category"]:  # juste sous le titre, avant le texte
        description = f"🏷️ **{post['category']}**\n\n{description}".rstrip()
    embed: dict[str, Any] = {
        "author": {"name": "LE CERCLE · ACTUALITÉS"},
        "title": post["title"][:256],
        "url": url,
        "description": description,
        "color": EMBED_COLOR,
        "fields": fields,
        "footer": {"text": "Le Cercle · lecture et likes sur le site"},
    }
    image = _absolute(post["cover_url"] or post["video_thumbnail_url"])
    if image:
        embed["image"] = {"url": image}
    if post["published_at"]:
        embed["timestamp"] = post["published_at"].isoformat()
    mentions = " ".join(f"<@&{role_id}>" for role_id in pings)
    return {
        "content": f"{mentions} 📰 **Nouvelle actualité** sur le site du Cercle".strip(),
        "embeds": [embed],
        # Boutons de lien (type 2, style 5) : de simples liens, aucune interaction à traiter.
        "components": [
            {
                "type": 1,
                "components": [
                    {
                        "type": 2,
                        "style": 5,
                        "label": "Lire l'article",
                        "emoji": {"name": "📖"},
                        "url": url,
                    },
                    {
                        "type": 2,
                        "style": 5,
                        "label": "Liker l'article",
                        "emoji": {"name": "❤️"},
                        "url": like_url,
                    },
                ],
            }
        ],
        # Le texte d'une actualité ne peut jamais mentionner @everyone ni un rôle.
        "allowed_mentions": {"parse": [], "roles": pings},
    }


def send_news(post: Mapping[str, Any], client: httpx.Client | None = None) -> None:
    """Annonce l'actualité dans le salon ; lève `DiscordBotError` en cas d'échec."""
    _post(
        settings.discord_news_channel_id,
        build_news_message(post),
        client,
        token=settings.discord_ladder_bot_token,
    )


# --- Coaching : messages privés et alertes ------------------------------------------------


def is_direct_message_configured() -> bool:
    """Messages privés du coaching : envoyés par le bot du classement (serveur de la communauté)."""
    return bool(settings.discord_ladder_bot_token)


def send_direct_message(
    discord_id: str, payload: dict[str, Any], client: httpx.Client | None = None
) -> None:
    """
    Message privé du bot du classement à un membre. Discord refuse quand la personne n'accepte
    pas les messages privés des membres du serveur, ou ne partage aucun serveur avec le bot :
    c'est une erreur normale (`DiscordBotError`), jamais un motif pour faire échouer l'action
    que le message décrit.
    """
    if not discord_id.isdigit():
        raise DiscordBotError("identifiant Discord invalide")
    headers = {
        "Authorization": f"Bot {settings.discord_ladder_bot_token}",
        "User-Agent": USER_AGENT,
    }
    owns_client = client is None
    client = client or httpx.Client(timeout=TIMEOUT_SECONDS)
    try:
        channel = client.post(
            f"{DISCORD_API}/users/@me/channels", json={"recipient_id": discord_id}, headers=headers
        )
        if not channel.is_success:
            raise DiscordBotError(_describe(channel))
        channel_id = str(channel.json()["id"])
    except (httpx.HTTPError, ValueError, KeyError) as error:
        raise DiscordBotError("Discord injoignable") from error
    finally:
        if owns_client:
            client.close()
    _post(
        channel_id,
        {**payload, "allowed_mentions": {"parse": []}},
        None,
        token=settings.discord_ladder_bot_token,
    )


def is_coaching_alerts_configured() -> bool:
    return bool(
        settings.discord_bot_token and settings.discord_coaching_alerts_channel_id.isdigit()
    )


def send_coaching_alert(payload: dict[str, Any], client: httpx.Client | None = None) -> None:
    """Alerte du coaching dans le salon privé de l'équipe (bot de modération)."""
    _post(
        settings.discord_coaching_alerts_channel_id,
        {**payload, "allowed_mentions": {"parse": []}},
        client,
    )
