"""
Notification par email des candidatures (SMTP, bibliothèque standard).

Texte brut uniquement : le contenu saisi par le candidat n'est jamais interprété
comme du HTML. `EmailMessage` refuse tout retour à la ligne dans un en-tête
(pas d'injection d'en-têtes) ; pseudo et contact sont de toute façon sur une ligne.
Réglages : voir docs/notifications-recrutement.md.
"""

import smtplib
import ssl
from collections.abc import Mapping
from email.message import EmailMessage
from typing import Any

from app.core.config import settings
from app.models.application import ROLE_LABELS_FR, contact_email

TIMEOUT_SECONDS = 15.0


class MailError(Exception):
    """L'email n'a pas pu être envoyé (serveur injoignable, identifiants refusés…)."""


def _sender() -> str:
    return settings.smtp_from or settings.smtp_user


def is_configured() -> bool:
    return bool(settings.smtp_host and settings.recruitment_email_recipients and _sender())


def build_email(application: Mapping[str, Any]) -> EmailMessage:
    role = ROLE_LABELS_FR[application["role_sought"]]
    message = EmailMessage()
    message["Subject"] = f"[Le Cercle] Nouvelle candidature — {role} ({application['handle']})"
    message["From"] = _sender()
    message["To"] = ", ".join(settings.recruitment_email_recipients)
    # Si le candidat a donné son email, « Répondre » lui écrit directement.
    reply_to = contact_email(application["contact"])
    if reply_to:
        message["Reply-To"] = reply_to
    lines = [
        f"Rôle visé : {role}",
        f"Pseudo    : {application['handle']}",
        f"Contact   : {application['contact']}",
    ]
    if application["link"]:
        lines.append(f"Lien      : {application['link']}")
    received = f"{application['created_at']:%d.%m.%Y à %H:%M} UTC"
    lines += [
        "",
        "Motivation :",
        application["motivation"],
        "",
        f"Reçue le {received} — candidature {str(application['id'])[:8]}",
    ]
    message.set_content("\n".join(lines))
    return message


def send_application(application: Mapping[str, Any]) -> None:
    """Envoie l'email aux destinataires ; lève `MailError` en cas d'échec."""
    message = build_email(application)
    try:
        if settings.smtp_security == "ssl":
            server: smtplib.SMTP = smtplib.SMTP_SSL(
                settings.smtp_host,
                settings.smtp_port,
                timeout=TIMEOUT_SECONDS,
                context=ssl.create_default_context(),
            )
        else:
            server = smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=TIMEOUT_SECONDS)
        with server:
            if settings.smtp_security == "starttls":
                server.starttls(context=ssl.create_default_context())
            if settings.smtp_user:
                server.login(settings.smtp_user, settings.smtp_password)
            server.send_message(message)
    except (smtplib.SMTPException, OSError) as error:
        raise MailError(f"envoi impossible ({type(error).__name__}: {error})") from error
