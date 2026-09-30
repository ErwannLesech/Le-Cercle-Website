"""
Point d'entrée UNIQUE du bot Discord du classement : /api/discord/interactions.

Discord appelle cette adresse à chaque commande (« Interactions Endpoint URL »
du portail développeur) : pas de connexion gateway, donc pas de second processus
à faire tourner à côté du backend (CLAUDE.md contrainte n°1). Mise en place pas
à pas : docs/discord-classement.md.

Toute requête est vérifiée (signature Ed25519, `discord_interactions.verify_signature`)
avant d'être lue comme du JSON : une requête mal signée n'est PAS de Discord.

`/lier` appelle Riot (potentiellement lent, cf. limiteur de débit) : sa réponse
est différée (Discord n'accorde que 3 secondes) puis complétée par une tâche de
fond, exactement comme le bouton « Actualiser » du site répond avant que la
synchronisation soit terminée.
"""

import logging
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Header, HTTPException, Request, Response, status

from app.core.config import settings
from app.services import discord_interactions as discord
from app.services import ladder_bot
from app.services.discord_embeds import error_reply

logger = logging.getLogger("uvicorn.error")

router = APIRouter(prefix="/api/discord", tags=["discord"])

MAX_LADDER_TOP = 25
DEFAULT_LADDER_TOP = 10


def _finish_link(
    interaction_token: str, *, discord_id: str, raw_riot_id: str, display_name: str | None
) -> None:
    """Tâche de fond de `/lier` : fait le travail, puis remplace la réponse différée."""
    try:
        content = ladder_bot.link_account(
            discord_id=discord_id, raw_riot_id=raw_riot_id, display_name=display_name
        )
    except Exception:  # la réponse Discord doit être remplacée même si tout casse
        logger.exception("Bot classement : /lier en échec (discord_id=%s)", discord_id)
        content = error_reply("Une erreur inattendue est survenue. Réessaie plus tard.")
    try:
        discord.edit_original_response(interaction_token, embeds=content["embeds"])
    except discord.DiscordInteractionError:
        logger.exception("Bot classement : réponse différée de /lier non envoyée")


def _finish_unlink(interaction_token: str, *, discord_id: str) -> None:
    try:
        content = ladder_bot.unlink_accounts(discord_id=discord_id)
    except Exception:
        logger.exception("Bot classement : /delier en échec (discord_id=%s)", discord_id)
        content = error_reply("Une erreur inattendue est survenue. Réessaie plus tard.")
    try:
        discord.edit_original_response(interaction_token, embeds=content["embeds"])
    except discord.DiscordInteractionError:
        logger.exception("Bot classement : réponse différée de /delier non envoyée")


def _embed_response(content: dict[str, Any], *, ephemeral: bool = True) -> dict[str, Any]:
    return discord.message_response(embeds=content["embeds"], ephemeral=ephemeral)


def _handle_command(interaction: dict, background: BackgroundTasks) -> dict[str, Any]:
    data = interaction.get("data") or {}
    name = data.get("name")
    token = interaction["token"]
    discord_id = discord.invoker_id(interaction)
    if discord_id is None:
        return _embed_response(error_reply("Identité Discord introuvable."))

    if name == "lier":
        raw_riot_id = discord.option_value(data, "riot_id")
        if not raw_riot_id:
            return _embed_response(
                error_reply("Le paramètre `riot_id` est obligatoire (`Pseudo#TAG`).")
            )
        display_name = discord.invoker_display_name(interaction)
        background.add_task(
            _finish_link,
            token,
            discord_id=discord_id,
            raw_riot_id=str(raw_riot_id),
            display_name=display_name,
        )
        return discord.message_response(response_type=discord.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE)

    if name == "delier":
        background.add_task(_finish_unlink, token, discord_id=discord_id)
        return discord.message_response(response_type=discord.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE)

    if name == "rang":
        # Lecture seule et rapide (aucun appel Riot) : pas besoin de différer la réponse.
        return _embed_response(ladder_bot.show_rank(discord_id=discord_id))

    if name == "classement":
        top_value = discord.option_value(data, "top")
        top = min(int(top_value), MAX_LADDER_TOP) if top_value else DEFAULT_LADDER_TOP
        # Publique (pas ephemeral) : le but est justement de se comparer dans le salon.
        return _embed_response(ladder_bot.show_ladder(top=top), ephemeral=False)

    return _embed_response(error_reply(f"Commande inconnue : {name}"))


@router.post("/interactions", response_model=None)
async def interactions(
    request: Request,
    background: BackgroundTasks,
    x_signature_ed25519: str = Header(...),
    x_signature_timestamp: str = Header(...),
) -> dict[str, Any] | Response:
    if not discord.is_configured():
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Bot du classement non configuré.")
    body = await request.body()
    if not discord.verify_signature(
        public_key_hex=settings.discord_ladder_public_key,
        signature_hex=x_signature_ed25519,
        timestamp=x_signature_timestamp,
        body=body,
    ):
        # 401, jamais 400 : c'est la vérification d'identité de Discord, pas une erreur de saisie.
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Signature invalide")

    interaction = await request.json()
    interaction_type = interaction.get("type")
    if interaction_type == discord.PING:
        return {"type": discord.PONG}
    if interaction_type == discord.APPLICATION_COMMAND:
        return _handle_command(interaction, background)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
