"""
Notification par email des candidatures (SMTP, bibliothèque standard).

Deux versions du même message : texte brut (repli des clients sans HTML) et HTML
aux couleurs du site (décision développeur du 2026-09-30, à valider avec le
client). Le contenu saisi par le candidat n'est JAMAIS interprété comme du HTML :
chaque valeur est échappée (`html.escape`) avant d'entrer dans le gabarit, et un
lien n'est rendu cliquable que s'il est en http(s). `EmailMessage` refuse tout
retour à la ligne dans un en-tête (pas d'injection d'en-têtes) ; pseudo et contact
sont de toute façon sur une ligne. Réglages : docs/notifications-recrutement.md.
"""

import smtplib
import ssl
from collections.abc import Mapping
from email.message import EmailMessage
from html import escape
from typing import Any
from urllib.parse import quote

from app.core.config import settings
from app.models.application import ROLE_LABELS_FR, contact_email

TIMEOUT_SECONDS = 15.0

# Palette du site (theme.css, thème clair) : un email ne peut pas lire les variables CSS,
# les valeurs sont donc reprises ici, en un seul endroit.
INK = "#1a1717"
PAPER = "#faf7f2"
CARD = "#ffffff"
RED = "#8c1f28"
MUTED = "#6b6461"
RULE = "#e4ddd2"
SERIF = "Georgia, 'Times New Roman', serif"
SANS = "-apple-system, 'Segoe UI', Helvetica, Arial, sans-serif"


class MailError(Exception):
    """L'email n'a pas pu être envoyé (serveur injoignable, identifiants refusés…)."""


def _sender() -> str:
    return settings.smtp_from or settings.smtp_user


def is_configured() -> bool:
    return bool(settings.smtp_host and settings.recruitment_email_recipients and _sender())


def _text_body(application: Mapping[str, Any], role: str, received: str) -> str:
    lines = [
        f"Rôle visé : {role}",
        f"Pseudo    : {application['handle']}",
        f"Contact   : {application['contact']}",
    ]
    if application["link"]:
        lines.append(f"Lien      : {application['link']}")
    lines += [
        "",
        "Motivation :",
        application["motivation"],
        "",
        f"Reçue le {received} - candidature {str(application['id'])[:8]}",
    ]
    return "\n".join(lines)


def _button(label: str, href: str, *, filled: bool) -> str:
    background, color = (RED, "#ffffff") if filled else (CARD, RED)
    return (
        f'<a href="{escape(href, quote=True)}" style="display:inline-block;margin:0 8px 8px 0;'
        f"padding:11px 22px;border:1px solid {RED};background:{background};color:{color};"
        f'font-family:{SANS};font-size:14px;font-weight:600;text-decoration:none;">'
        f"{escape(label)}</a>"
    )


def _detail_row(label: str, value_html: str) -> str:
    return (
        f'<tr><td style="padding:10px 16px 10px 0;border-top:1px solid {RULE};width:110px;'
        f"font-family:{SANS};font-size:11px;letter-spacing:1.5px;text-transform:uppercase;"
        f'color:{MUTED};vertical-align:top;">{escape(label)}</td>'
        f'<td style="padding:10px 0;border-top:1px solid {RULE};font-family:{SANS};'
        f'font-size:15px;color:{INK};vertical-align:top;">{value_html}</td></tr>'
    )


def _mailto(address: str) -> str:
    return f"mailto:{quote(address, safe='@')}"


def _clickable(link: str | None) -> str | None:
    """Le lien s'il est en http(s) ; sinon None (jamais de `javascript:` ou autre schéma cliquable)."""
    return link if link and link.lower().startswith(("https://", "http://")) else None


def build_html(application: Mapping[str, Any], role: str, received: str) -> str:
    """Version HTML : gabarit en tableaux et styles en ligne (seule mise en page fiable en email)."""
    handle = escape(application["handle"])
    rows = [
        _detail_row("Poste visé", escape(role)),
        _detail_row("Pseudo", f"<strong>{handle}</strong>"),
    ]
    reply_to = contact_email(application["contact"])
    contact = escape(application["contact"])
    if reply_to:
        mailto = escape(_mailto(reply_to), quote=True)
        contact = f'<a href="{mailto}" style="color:{RED};">{contact}</a>'
    rows.append(_detail_row("Contact", contact))

    link = application["link"]
    safe_link = _clickable(link)
    if link:
        shown = escape(link)
        rows.append(
            _detail_row(
                "Lien",
                f'<a href="{escape(safe_link, quote=True)}" style="color:{RED};'
                f'word-break:break-all;">{shown}</a>'
                if safe_link
                else f'<span style="word-break:break-all;">{shown}</span>',
            )
        )

    buttons = []
    if reply_to:
        buttons.append(
            _button(f"Répondre à {application['handle']}", _mailto(reply_to), filled=True)
        )
    if safe_link:
        buttons.append(_button("Voir le profil / la chaîne", safe_link, filled=not buttons))
    actions = (
        f'<tr><td style="padding:8px 40px 28px;">{"".join(buttons)}</td></tr>' if buttons else ""
    )

    motivation = escape(application["motivation"]).replace("\n", "<br>")
    reference = escape(str(application["id"])[:8])
    site = settings.public_site_url
    site_line = (
        f' · <a href="{escape(site, quote=True)}" style="color:{MUTED};">'
        f"{escape(site.split('://', 1)[1])}</a>"
        if site
        else ""
    )
    label = f"font-family:{SANS};font-size:11px;letter-spacing:1.5px;text-transform:uppercase"
    return f"""<!doctype html>
<html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><title>Nouvelle candidature</title></head>
<body style="margin:0;padding:0;background:{PAPER};">
<div style="display:none;max-height:0;overflow:hidden;">{handle} - {escape(role)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:{PAPER};">
<tr><td align="center" style="padding:32px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0"
  style="width:100%;max-width:600px;background:{CARD};border:1px solid {INK};border-top:5px solid {RED};">
<tr><td style="padding:32px 40px 8px;">
  <div style="font-family:{SERIF};font-size:13px;letter-spacing:6px;color:{INK};">LE CERCLE</div>
  <div style="{label};color:{RED};margin-top:4px;">Recrutement</div>
</td></tr>
<tr><td style="padding:16px 40px 4px;">
  <h1 style="margin:0;font-family:{SERIF};font-size:28px;line-height:1.2;font-weight:normal;color:{INK};">Nouvelle candidature</h1>
  <div style="width:48px;height:2px;background:{RED};margin-top:14px;"></div>
</td></tr>
<tr><td style="padding:20px 40px 8px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-bottom:1px solid {RULE};">{"".join(rows)}</table>
</td></tr>
<tr><td style="padding:20px 40px 24px;">
  <div style="{label};color:{MUTED};margin-bottom:10px;">Motivation</div>
  <div style="border-left:3px solid {RED};padding:2px 0 2px 16px;font-family:{SERIF};font-size:16px;line-height:1.6;color:{INK};">{motivation}</div>
</td></tr>
{actions}
<tr><td style="padding:16px 40px 28px;border-top:1px solid {RULE};font-family:{SANS};font-size:12px;line-height:1.6;color:{MUTED};">
  Reçue le {escape(received)} · candidature {reference}<br>
  Le Cercle · structure esport League of Legends{site_line}
</td></tr>
</table>
</td></tr></table>
</body></html>"""


def build_email(application: Mapping[str, Any]) -> EmailMessage:
    role = ROLE_LABELS_FR[application["role_sought"]]
    message = EmailMessage()
    message["Subject"] = f"[Le Cercle] Nouvelle candidature - {role} ({application['handle']})"
    message["From"] = _sender()
    message["To"] = ", ".join(settings.recruitment_email_recipients)
    # Si le candidat a donné son email, « Répondre » lui écrit directement.
    reply_to = contact_email(application["contact"])
    if reply_to:
        message["Reply-To"] = reply_to
    received = f"{application['created_at']:%d.%m.%Y à %H:%M} UTC"
    message.set_content(_text_body(application, role, received))
    message.add_alternative(build_html(application, role, received), subtype="html")
    return message


def is_sender_configured() -> bool:
    """Un serveur SMTP et un expéditeur suffisent pour écrire à une personne (hors recrutement)."""
    return bool(settings.smtp_host and _sender())


def sender_address() -> str:
    return _sender()


def deliver(message: EmailMessage) -> None:
    """Remet le message au serveur SMTP ; lève `MailError` en cas d'échec."""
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


def send_application(application: Mapping[str, Any]) -> None:
    """Envoie l'email aux destinataires ; lève `MailError` en cas d'échec."""
    deliver(build_email(application))
