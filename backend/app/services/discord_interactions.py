"""
Protocole « Interactions » de Discord : vérification de signature et réponses.

Générique — ne connaît rien du classement. Un « Interactions Endpoint » reçoit
en HTTP ce qu'une connexion gateway (`discord.py`) recevrait en flux continu :
pas de connexion permanente à maintenir, donc pas de second processus (CLAUDE.md
contrainte n°1). Chaque requête est signée par Discord (Ed25519) ; on vérifie
cette signature avec `cryptography`, déjà présente via `python-jose[cryptography]`
— aucune dépendance ajoutée.

Doc Discord : https://discord.com/developers/docs/interactions/receiving-and-responding
"""

import logging
from typing import Any

import httpx
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

from app.core.config import settings

logger = logging.getLogger("uvicorn.error")

DISCORD_API = "https://discord.com/api/v10"
USER_AGENT = "DiscordBot (https://github.com/ErwannLesech/le-cercle-website, 1.0)"
TIMEOUT_SECONDS = 10.0

# --- Types d'interaction et de réponse (sous-ensemble utilisé ici) -----------
PING = 1
APPLICATION_COMMAND = 2

PONG = 1
CHANNEL_MESSAGE_WITH_SOURCE = 4
DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE = 5

# Flag « ephemeral » : la réponse n'est visible que par la personne qui a tapé la commande.
EPHEMERAL = 1 << 6


class DiscordInteractionError(Exception):
    """La réponse différée n'a pas pu être modifiée (jeton expiré, Discord injoignable…)."""


def is_configured() -> bool:
    return bool(
        settings.discord_ladder_public_key
        and settings.discord_ladder_app_id
        and settings.discord_ladder_bot_token
    )


def verify_signature(
    *, public_key_hex: str, signature_hex: str, timestamp: str, body: bytes
) -> bool:
    """
    Discord signe `timestamp + body` en Ed25519 ; sans une signature valide, la
    requête n'est PAS de Discord (n'importe qui pourrait sinon appeler l'adresse
    et se faire passer pour lui) et doit être rejetée (401), jamais traitée.
    """
    try:
        key = Ed25519PublicKey.from_public_bytes(bytes.fromhex(public_key_hex))
        key.verify(bytes.fromhex(signature_hex), timestamp.encode() + body)
        return True
    except (InvalidSignature, ValueError):
        return False


# Aucun texte affiché (pseudo, équipe…) ne doit jamais pouvoir mentionner quelqu'un.
NO_MENTIONS: dict[str, Any] = {"parse": []}


def message_response(
    content: str = "",
    *,
    embeds: list[dict[str, Any]] | None = None,
    response_type: int = CHANNEL_MESSAGE_WITH_SOURCE,
    ephemeral: bool = True,
) -> dict[str, Any]:
    """Corps JSON d'une réponse immédiate (ou de l'accusé « différé », sans `data`)."""
    if response_type == DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE:
        return {"type": response_type, "data": {"flags": EPHEMERAL if ephemeral else 0}}
    return {
        "type": response_type,
        "data": {
            "content": content,
            "embeds": embeds or [],
            "allowed_mentions": NO_MENTIONS,
            "flags": EPHEMERAL if ephemeral else 0,
        },
    }


def edit_original_response(
    interaction_token: str, *, content: str = "", embeds: list[dict[str, Any]] | None = None
) -> None:
    """
    Modifie la réponse différée (après un `DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE`).

    Discord n'accorde que 3 secondes pour la première réponse : le bot accuse
    donc réception tout de suite, fait l'appel Riot (limité en débit, potentiellement
    lent) dans une tâche de fond, puis vient remplacer le texte ici. Aucun jeton de
    bot requis pour cet appel : le jeton d'interaction suffit (valable 15 minutes).
    """
    url = f"{DISCORD_API}/webhooks/{settings.discord_ladder_app_id}/{interaction_token}/messages/@original"
    try:
        response = httpx.patch(
            url,
            json={"content": content, "embeds": embeds or [], "allowed_mentions": NO_MENTIONS},
            headers={"User-Agent": USER_AGENT},
            timeout=TIMEOUT_SECONDS,
        )
    except httpx.HTTPError as error:
        raise DiscordInteractionError("Discord injoignable") from error
    if not response.is_success:
        raise DiscordInteractionError(f"HTTP {response.status_code} — {response.text[:200]}")


def option_value(data: dict[str, Any], name: str) -> Any:
    """Valeur d'une option de commande (`data.options[]`), ou None si absente."""
    for option in data.get("options") or []:
        if option.get("name") == name:
            return option.get("value")
    return None


def _invoker_user(interaction: dict[str, Any]) -> dict[str, Any]:
    member = interaction.get("member") or {}
    return member.get("user") or interaction.get("user") or {}


def invoker_id(interaction: dict[str, Any]) -> str | None:
    """Identifiant Discord de la personne qui a tapé la commande (membre de serveur ou MP)."""
    user_id = _invoker_user(interaction).get("id")
    return str(user_id) if user_id else None


def invoker_display_name(interaction: dict[str, Any]) -> str | None:
    """
    Pseudo affiché de la personne qui a tapé la commande : le nom d'affichage global
    (« display name »), ou à défaut son identifiant Discord (« username »). Vient
    directement de la charge Discord — aucun appel API supplémentaire.
    """
    user = _invoker_user(interaction)
    name = user.get("global_name") or user.get("username")
    if not name:
        return None
    return str(name).strip() or None
