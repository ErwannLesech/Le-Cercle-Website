"""
Messages du coaching : e-mail au représentant légal d'un élève mineur, messages privés Discord
aux coachs et aux élèves (cf. docs/coaching.md).

Les élèves n'ont pas d'e-mail sur le site : leur seul canal est Discord (message privé du bot).
Une notification n'échoue jamais l'action qu'elle décrit : un envoi raté est seulement écrit dans
les logs, et chaque canal non configuré est simplement ignoré.
"""

import logging
from collections.abc import Mapping, Sequence
from datetime import datetime
from email.message import EmailMessage
from html import escape
from typing import Any
from zoneinfo import ZoneInfo

from app.core.config import settings
from app.services import discord_bot, mailer

logger = logging.getLogger("uvicorn.error")

PARIS = ZoneInfo("Europe/Paris")


def _when(moment: datetime, locale: str = "fr") -> str:
    local = moment.astimezone(PARIS)
    if locale == "en":
        return f"{local:%a %d %b %Y, %H:%M} (Paris time)"
    return f"{local:%d/%m/%Y à %H:%M} (heure de Paris)"


def guardian_link(token: str) -> str:
    return f"{settings.public_site_url}/coaching/autorisation/{token}"


def send_guardian_request(
    to: str,
    guardian_name: str,
    student_name: str,
    token: str,
    sessions: Sequence[Mapping[str, Any]],
) -> bool:
    """
    Demande son accord au représentant légal d'un élève de moins de 18 ans. Renvoie False (sans
    lever) si l'e-mail n'est pas parti, pour que l'API le signale à l'élève.
    """
    if not mailer.is_sender_configured() or not settings.public_site_url:
        logger.warning(
            "Autorisation parentale : e-mail non configuré (SMTP_*, SITE_URL), "
            "la demande pour %s n'a pas été envoyée.",
            student_name,
        )
        return False
    link = guardian_link(token)
    lines = [
        f"{coach_session['coach_name']} - {coach_session['offer_title']} - "
        f"{_when(coach_session['starts_at'])}"
        for coach_session in sessions
    ]
    text = (
        f"Bonjour {guardian_name},\n\n"
        f"{student_name} souhaite réserver une séance de coaching sur le site Le Cercle "
        "(League of Legends) et a indiqué avoir moins de 18 ans : l'accord d'un représentant "
        "légal est nécessaire.\n\n"
        "Séance(s) demandée(s) :\n" + "\n".join(f"- {line}" for line in lines) + "\n\n"
        f"Pour donner votre accord (ou le refuser en ignorant ce message) : {link}\n\n"
        "Ce lien est personnel et expire sous quelques jours. Votre accord vaut pour les "
        "séances de coaching de ce compte pendant 12 mois et reste révocable en écrivant à "
        "l'adresse de contact du site.\n"
    )
    items = "".join(f"<li>{escape(line)}</li>" for line in lines)
    html = (
        f"<p>Bonjour {escape(guardian_name)},</p>"
        f"<p><strong>{escape(student_name)}</strong> souhaite réserver une séance de coaching sur "
        "le site Le Cercle (League of Legends) et a indiqué avoir moins de 18 ans : l'accord d'un "
        "représentant légal est nécessaire.</p>"
        f"<p>Séance(s) demandée(s) :</p><ul>{items}</ul>"
        f'<p><a href="{escape(link, quote=True)}" style="color:{mailer.RED};">'
        "Donner mon accord</a><br>(ou ignorez ce message pour refuser)</p>"
        "<p>Ce lien est personnel et expire sous quelques jours. Votre accord vaut pour les "
        "séances de coaching de ce compte pendant 12 mois et reste révocable en écrivant à "
        "l'adresse de contact du site.</p>"
    )
    message = EmailMessage()
    message["Subject"] = "[Le Cercle] Autorisation pour une séance de coaching"
    message["From"] = mailer.sender_address()
    message["To"] = to
    message.set_content(text)
    body = f'<div style="font-family:{mailer.SANS};color:{mailer.INK};">{html}</div>'
    message.add_alternative(body, subtype="html")
    try:
        mailer.deliver(message)
    except mailer.MailError as error:
        logger.warning("Autorisation parentale : envoi échoué : %s", error)
        return False
    return True


def direct_message(discord_id: str | None, text: str) -> None:
    """Message privé Discord, sans jamais lever."""
    if not discord_id or not discord_bot.is_direct_message_configured():
        return
    try:
        discord_bot.send_direct_message(discord_id, text)
    except discord_bot.DiscordBotError as error:
        logger.info("Coaching : message privé non remis (%s)", error)
    except Exception:  # une notification ne doit jamais faire tomber la requête
        logger.exception("Coaching : erreur inattendue pendant un message privé")


def _site(path: str) -> str:
    return f"{settings.public_site_url}{path}" if settings.public_site_url else ""


def booking_requested(coach: Mapping[str, Any], booking: Mapping[str, Any], student: str) -> None:
    """Au coach : une séance vient d'être réservée (à valider si `pending_coach`)."""
    to_validate = booking["status"] == "pending_coach"
    text = (
        f"**Coaching** - {student} a réservé « {booking['offer_title']} » le "
        f"{_when(booking['starts_at'])}."
    )
    if to_validate:
        text += f" À confirmer ou refuser depuis ton espace coach : {_site('/coaching/espace')}"
    direct_message(coach["discord_id"], text)


def booking_confirmed(student_discord_id: str, booking: Mapping[str, Any]) -> None:
    text = (
        f"**Coaching** - ta séance « {booking['offer_title']} » avec {booking['coach_name']} est "
        f"confirmée : {_when(booking['starts_at'])}."
    )
    if booking.get("meeting_url"):
        text += f"\nLien de la séance : {booking['meeting_url']}"
    direct_message(student_discord_id, text)


def booking_cancelled(discord_id: str, booking: Mapping[str, Any], *, by: str, other: str) -> None:
    text = (
        f"**Coaching** - la séance « {booking['offer_title']} » du "
        f"{_when(booking['starts_at'])} avec {other} a été annulée ({by})."
    )
    direct_message(discord_id, text)


def reminder(discord_id: str, booking: Mapping[str, Any], *, other: str, soon: bool) -> None:
    when = "dans une heure" if soon else "demain"
    text = f"**Coaching** - rappel : séance « {booking['offer_title']} » avec {other} {when}, "
    text += f"{_when(booking['starts_at'])}."
    if booking.get("meeting_url"):
        text += f"\nLien : {booking['meeting_url']}"
    direct_message(discord_id, text)
