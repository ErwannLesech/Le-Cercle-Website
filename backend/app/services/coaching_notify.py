"""
Notifications du coaching (cahier des charges, section 9).

- Messages privés Discord (bot du classement) à l'élève et au coach : confirmation (avec les
  coordonnées du coach et le lien vers le `.ics`), annulation, remboursement, rappels 24 h et 1 h.
- E-mails au représentant légal d'un mineur : demande d'accord, confirmation de paiement (`.ics`
  joint).
- Alertes de l'équipe dans `DISCORD_COACHING_ALERTS_CHANNEL_ID` (bot de modération).

Deux temps : `prepare` lit tout ce qu'il faut en base (dans la requête, avec sa connexion) et
exécute les remboursements automatiques ; `dispatch` envoie, sans base, après la réponse. Un échec
d'envoi est écrit dans les logs et n'est jamais remonté.
"""

import logging
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from email.message import EmailMessage
from html import escape
from typing import Any
from uuid import UUID

import psycopg

from app.core.config import settings
from app.services import discord_bot, mailer
from app.services.coaching_bookings import Notice, RefundFailed, payment_for_booking, refund_payment
from app.services.coaching_rules import zone

logger = logging.getLogger("uvicorn.error")

EMBED_COLOR = discord_bot.EMBED_COLOR
SESSION_TYPE_LABELS = {
    "fr": {
        "individual": "individuelle",
        "duo": "en duo",
        "team": "en équipe",
        "coach_training": "formation de coach",
    },
    "en": {
        "individual": "one-on-one",
        "duo": "duo",
        "team": "team",
        "coach_training": "coach training",
    },
}


@dataclass
class Prepared:
    kind: str
    context: dict[str, Any]
    data: dict[str, Any]


def euros(cents: int, locale: str = "fr") -> str:
    if locale == "en":
        return f"€{cents / 100:,.2f}"
    return f"{cents / 100:.2f} €".replace(".", ",")


def _ts(moment: datetime, style: str = "F") -> str:
    """Horodatage Discord : chacun le lit dans son propre fuseau."""
    return f"<t:{int(moment.timestamp())}:{style}>"


def booking_context(conn: psycopg.Connection, booking_id: UUID | str) -> dict[str, Any] | None:
    row = conn.execute(
        """
        SELECT b.id, b.status, b.starts_at, b.ends_at, b.price_cents, b.payer_kind,
               b.student_note, b.refundable_until, b.created_at, b.cancel_reason,
               o.title AS offer_title, o.duration_minutes, o.session_type,
               c.display_name AS coach_name, c.slug AS coach_slug, c.timezone AS coach_timezone,
               c.discord_private, c.visio_url, c.stripe_account_id,
               cu.discord_id AS coach_discord_id,
               su.discord_id AS student_discord_id, su.display_name AS student_name,
               su.locale AS student_locale,
               (SELECT pc.parent_email FROM parental_consents pc WHERE pc.booking_id = b.id
                ORDER BY pc.created_at DESC LIMIT 1) AS parent_email,
               COALESCE((SELECT array_agg(bp.display_name ORDER BY bp.display_name)
                         FROM booking_participants bp WHERE bp.booking_id = b.id), '{}')
                   AS participants
        FROM bookings b
        JOIN coach_offers o ON o.id = b.offer_id
        JOIN coaches c ON c.id = b.coach_id
        JOIN users cu ON cu.id = c.user_id
        JOIN users su ON su.id = b.student_id
        WHERE b.id = %s
        """,
        (booking_id,),
    ).fetchone()
    return dict(row) if row else None


def prepare(conn: psycopg.Connection, notices: Iterable[Notice]) -> list[Prepared]:
    """Charge le contexte de chaque notification ; exécute les remboursements automatiques."""
    prepared: list[Prepared] = []
    for notice in notices:
        data = dict(notice.data)
        if notice.kind == "auto_refund":
            payment = payment_for_booking(conn, notice.booking_id)
            text = "Paiement reçu après expiration, créneau déjà pris : remboursement intégral automatique."
            if payment is not None:
                try:
                    refund = refund_payment(
                        conn,
                        payment["id"],
                        amount_cents=None,
                        reason="Paiement reçu après expiration, créneau déjà pris",
                        initiated_by="system",
                        actor=None,
                    )
                    data["refunded_cents"] = refund["amount_cents"]
                except RefundFailed:
                    text += " ÉCHEC du remboursement : à relancer depuis l'administration."
            context = booking_context(conn, notice.booking_id)
            if context:
                prepared.append(Prepared("alert", context, {"text": text}))
                if data.get("refunded_cents"):
                    prepared.append(Prepared("refunded", context, data))
            continue
        context = booking_context(conn, notice.booking_id)
        if context is None:
            continue
        prepared.append(Prepared(notice.kind, context, data))
    return prepared


def dispatch(prepared: Iterable[Prepared]) -> None:
    """Envoie les notifications préparées ; ne lève jamais."""
    for item in prepared:
        try:
            _SENDERS[item.kind](item.context, item.data)
        except Exception:  # une notification ne doit jamais faire tomber la tâche
            logger.exception("Coaching : notification « %s » impossible", item.kind)


# --- Envois --------------------------------------------------------------------------------


def _dm(discord_id: str | None, embed: dict[str, Any], label: str) -> None:
    if not discord_id or not discord_bot.is_direct_message_configured():
        logger.info("Coaching : message privé « %s » non envoyé (bot non configuré)", label)
        return
    try:
        discord_bot.send_direct_message(discord_id, {"embeds": [embed]})
    except discord_bot.DiscordBotError as error:
        logger.warning("Coaching : message privé « %s » refusé : %s", label, error)


def _site(path: str) -> str | None:
    return f"{settings.public_site_url}{path}" if settings.public_site_url else None


def _contact_lines(ctx: Mapping[str, Any], locale: str) -> list[str]:
    lines = []
    if ctx["discord_private"]:
        lines.append(f"Discord : `{ctx['discord_private']}`")
    if ctx["visio_url"]:
        lines.append(("Visio" if locale == "fr" else "Video call") + f" : {ctx['visio_url']}")
    return lines


def _embed(
    title: str, description: str, fields: list[dict[str, Any]], url: str | None
) -> dict[str, Any]:
    embed: dict[str, Any] = {
        "author": {"name": "LE CERCLE · COACHING"},
        "title": title[:256],
        "description": description[:4000],
        "color": EMBED_COLOR,
        "fields": fields[:25],
    }
    if url:
        embed["url"] = url
    return embed


def _send_confirmed(ctx: Mapping[str, Any], _: Mapping[str, Any]) -> None:
    locale = ctx["student_locale"] if ctx["student_locale"] in ("fr", "en") else "fr"
    start = ctx["starts_at"]
    page = _site(f"/coaching/reservation/{ctx['id']}")
    contact = _contact_lines(ctx, locale)
    if locale == "fr":
        title = f"Séance confirmée avec {ctx['coach_name']}"
        description = f"**{ctx['offer_title']}** · {ctx['duration_minutes']} min\n{_ts(start)} ({_ts(start, 'R')})"
        fields = [
            {"name": "Contact du coach", "value": "\n".join(contact) or "Sur la page de la séance"}
        ]
        fields.append(
            {
                "name": "Annulation",
                "value": f"Remboursée en totalité jusqu'au {_ts(ctx['refundable_until'], 'f')}.",
            }
        )
        if page:
            fields.append({"name": "Agenda", "value": f"Fichier .ics et détails : {page}"})
    else:
        title = f"Session confirmed with {ctx['coach_name']}"
        description = f"**{ctx['offer_title']}** · {ctx['duration_minutes']} min\n{_ts(start)} ({_ts(start, 'R')})"
        fields = [{"name": "Coach contact", "value": "\n".join(contact) or "On the session page"}]
        fields.append(
            {
                "name": "Cancellation",
                "value": f"Fully refunded until {_ts(ctx['refundable_until'], 'f')}.",
            }
        )
        if page:
            fields.append({"name": "Calendar", "value": f".ics file and details: {page}"})
    _dm(ctx["student_discord_id"], _embed(title, description, fields, page), "confirmation élève")

    coach_fields = [
        {"name": "Élève", "value": ctx["student_name"], "inline": True},
        {"name": "Prix", "value": euros(ctx["price_cents"]), "inline": True},
    ]
    if ctx["participants"]:
        coach_fields.append(
            {"name": "Autres participants", "value": ", ".join(ctx["participants"])}
        )
    if ctx["student_note"]:
        coach_fields.append({"name": "Note de l'élève", "value": ctx["student_note"][:1000]})
    if ctx["payer_kind"] == "parent":
        coach_fields.append(
            {
                "name": "Élève mineur",
                "value": "Utilise un canal traçable (salon Discord ou visio enregistrable), "
                "jamais un échange privé non traçable (charte du coach).",
            }
        )
    _dm(
        ctx["coach_discord_id"],
        _embed(
            f"Nouvelle séance : {ctx['offer_title']}",
            f"{_ts(start)} ({_ts(start, 'R')})",
            coach_fields,
            _site("/coaching/espace"),
        ),
        "confirmation coach",
    )
    if ctx["payer_kind"] == "parent" and ctx["parent_email"]:
        _email_parent_confirmation(ctx)


def _send_cancelled(ctx: Mapping[str, Any], data: Mapping[str, Any]) -> None:
    by = data.get("by")
    refunded = int(data.get("refunded_cents") or 0)
    start = ctx["starts_at"]
    locale = ctx["student_locale"] if ctx["student_locale"] in ("fr", "en") else "fr"
    if by in ("coach", "admin"):
        if locale == "fr":
            who = "Ton coach" if by == "coach" else "L'équipe du Cercle"
            title = "Séance annulée"
            description = f"{who} a annulé ta séance **{ctx['offer_title']}** du {_ts(start)}."
            refund = (
                f"{euros(refunded)} remboursés (sous 5 à 10 jours selon ta banque)."
                if refunded
                else "Aucun remboursement."
            )
            fields = [{"name": "Remboursement", "value": refund}]
        else:
            who = "Your coach" if by == "coach" else "Le Cercle"
            title = "Session cancelled"
            description = f"{who} cancelled your **{ctx['offer_title']}** session on {_ts(start)}."
            refund = (
                f"{euros(refunded, 'en')} refunded (5 to 10 days depending on your bank)."
                if refunded
                else "No refund."
            )
            fields = [{"name": "Refund", "value": refund}]
        if data.get("reason") and by == "coach":
            fields.append(
                {
                    "name": "Motif" if locale == "fr" else "Reason",
                    "value": str(data["reason"])[:500],
                }
            )
        _dm(
            ctx["student_discord_id"],
            _embed(title, description, fields, _site("/coaching/mes-seances")),
            "annulation élève",
        )
    if by in ("student", "admin"):
        who = ctx["student_name"] if by == "student" else "L'équipe du Cercle"
        _dm(
            ctx["coach_discord_id"],
            _embed(
                "Séance annulée",
                f"{who} a annulé la séance **{ctx['offer_title']}** du {_ts(start)}. "
                "Le créneau est de nouveau libre.",
                [],
                _site("/coaching/espace"),
            ),
            "annulation coach",
        )


def _send_refunded(ctx: Mapping[str, Any], data: Mapping[str, Any]) -> None:
    refunded = int(data.get("refunded_cents") or 0)
    if not refunded:
        return
    locale = ctx["student_locale"] if ctx["student_locale"] in ("fr", "en") else "fr"
    if locale == "fr":
        embed = _embed(
            "Remboursement effectué",
            f"{euros(refunded)} remboursés pour la séance **{ctx['offer_title']}** "
            f"du {_ts(ctx['starts_at'])} (sous 5 à 10 jours selon ta banque).",
            [],
            _site("/coaching/mes-seances"),
        )
    else:
        embed = _embed(
            "Refund issued",
            f"{euros(refunded, 'en')} refunded for your **{ctx['offer_title']}** session "
            f"on {_ts(ctx['starts_at'])} (5 to 10 days depending on your bank).",
            [],
            _site("/coaching/mes-seances"),
        )
    _dm(ctx["student_discord_id"], embed, "remboursement")


def _send_reminder(ctx: Mapping[str, Any], data: Mapping[str, Any]) -> None:
    hours = int(data.get("hours") or 24)
    start = ctx["starts_at"]
    locale = ctx["student_locale"] if ctx["student_locale"] in ("fr", "en") else "fr"
    contact = _contact_lines(ctx, locale)
    if locale == "fr":
        title = f"Rappel : séance {'demain' if hours == 24 else 'dans une heure'}"
        fields = [
            {"name": "Contact du coach", "value": "\n".join(contact) or "Sur la page de la séance"}
        ]
    else:
        title = f"Reminder: session {'tomorrow' if hours == 24 else 'in one hour'}"
        fields = [{"name": "Coach contact", "value": "\n".join(contact) or "On the session page"}]
    _dm(
        ctx["student_discord_id"],
        _embed(
            title,
            f"**{ctx['offer_title']}** · {ctx['coach_name']}\n{_ts(start)}",
            fields,
            _site(f"/coaching/reservation/{ctx['id']}"),
        ),
        f"rappel {hours} h élève",
    )
    _dm(
        ctx["coach_discord_id"],
        _embed(
            f"Rappel : séance {'demain' if hours == 24 else 'dans une heure'}",
            f"**{ctx['offer_title']}** avec {ctx['student_name']}\n{_ts(start)}",
            [{"name": "Note de l'élève", "value": ctx["student_note"][:1000]}]
            if ctx["student_note"]
            else [],
            _site("/coaching/espace"),
        ),
        f"rappel {hours} h coach",
    )


def _send_alert(ctx: Mapping[str, Any], data: Mapping[str, Any]) -> None:
    text = str(data.get("text") or "Alerte coaching")
    if not discord_bot.is_coaching_alerts_configured():
        logger.warning("Coaching (alerte, salon non configuré) : %s", text)
        return
    fields = []
    if ctx.get("id"):
        fields = [
            {"name": "Séance", "value": f"{ctx.get('offer_title', '')} · {_ts(ctx['starts_at'])}"},
            {"name": "Coach", "value": ctx.get("coach_name") or "-", "inline": True},
            {"name": "Élève", "value": ctx.get("student_name") or "-", "inline": True},
        ]
    embed = _embed("Alerte coaching", text, fields, _site("/admin/coaching"))
    embed["author"] = {"name": "LE CERCLE · COACHING · ALERTE"}
    try:
        discord_bot.send_coaching_alert({"embeds": [embed]})
    except discord_bot.DiscordBotError as error:
        logger.warning("Coaching : alerte non publiée (%s) : %s", error, text)


def send_plain_alert(text: str) -> None:
    """Alerte sans séance (compte coach bloqué, versement échoué)."""
    _send_alert({}, {"text": text})


# --- E-mails au représentant légal --------------------------------------------------------


def _send_parent_request(ctx: Mapping[str, Any], data: Mapping[str, Any]) -> None:
    email, token = data.get("email"), data.get("token")
    if not email or not token:
        return
    link = _site(f"/coaching/accord/{token}")
    if not mailer.is_sender_configured() or not link:
        logger.warning(
            "Coaching : demande au représentant légal NON envoyée (SMTP_HOST, SMTP_FROM ou "
            "SITE_URL manquant) pour la séance %s",
            str(ctx["id"])[:8],
        )
        return
    start = ctx["starts_at"].astimezone(zone(ctx["coach_timezone"]))
    consent_valid = bool(data.get("consent_valid"))
    message = EmailMessage()
    message["Subject"] = (
        f"[Le Cercle] Paiement d'une séance de coaching pour {ctx['student_name']}"
        if consent_valid
        else f"[Le Cercle] Accord demandé pour une séance de coaching de {ctx['student_name']}"
    )
    message["From"] = mailer.sender_address()
    message["To"] = str(email)
    intro = (
        f"{ctx['student_name']} a réservé une nouvelle séance de coaching League of Legends sur le "
        "site du Cercle. Ton accord, donné il y a moins de 12 mois, est toujours valable : il reste "
        "à régler la séance."
        if consent_valid
        else f"{ctx['student_name']} (mineur) souhaite réserver une séance de coaching League of "
        "Legends sur le site du Cercle. Ton accord et ton paiement sont nécessaires."
    )
    lines = [
        "Bonjour,",
        "",
        intro,
        "",
        f"Coach : {ctx['coach_name']}",
        f"Séance : {ctx['offer_title']} ({ctx['duration_minutes']} min)",
        f"Date : {start:%d/%m/%Y à %H:%M} ({ctx['coach_timezone']})",
        f"Prix : {euros(ctx['price_cents'])}",
        "",
        f"Lire le récapitulatif et répondre : {link}",
        "",
        "Le créneau est réservé 48 heures. Sans réponse, la demande expire d'elle-même.",
        "Si tu n'es pas concerné(e), ignore simplement ce message.",
        "",
        "Le Cercle · structure esport League of Legends",
    ]
    message.set_content("\n".join(lines))
    message.add_alternative(_parent_html(lines, link), subtype="html")
    try:
        mailer.deliver(message)
    except mailer.MailError as error:
        logger.warning("Coaching : e-mail au représentant légal refusé : %s", error)


def _parent_html(lines: list[str], link: str | None) -> str:
    body = "".join(
        f'<p style="margin:0 0 10px;font-family:{mailer.SANS};font-size:15px;color:{mailer.INK};">'
        f"{escape(line) or '&nbsp;'}</p>"
        for line in lines
        if not link or link not in line
    )
    button = (
        f'<p style="margin:18px 0;"><a href="{escape(link, quote=True)}" style="display:inline-block;'
        f"padding:12px 22px;background:{mailer.RED};color:#ffffff;font-family:{mailer.SANS};"
        f'font-weight:600;text-decoration:none;">Voir la demande</a></p>'
        if link
        else ""
    )
    return (
        f'<!doctype html><html lang="fr"><body style="margin:0;background:{mailer.PAPER};">'
        f'<div style="max-width:600px;margin:0 auto;padding:32px;background:{mailer.CARD};'
        f'border-top:5px solid {mailer.RED};">'
        f'<div style="font-family:{mailer.SERIF};letter-spacing:6px;color:{mailer.INK};">LE CERCLE</div>'
        f'<div style="font-family:{mailer.SANS};font-size:11px;letter-spacing:2px;color:{mailer.RED};'
        f'margin:4px 0 20px;">COACHING</div>{body}{button}</div></body></html>'
    )


def _email_parent_confirmation(ctx: Mapping[str, Any]) -> None:
    if not mailer.is_sender_configured():
        logger.warning("Coaching : confirmation au représentant légal non envoyée (SMTP absent)")
        return
    start = ctx["starts_at"].astimezone(zone(ctx["coach_timezone"]))
    message = EmailMessage()
    message["Subject"] = f"[Le Cercle] Paiement confirmé - séance de {ctx['student_name']}"
    message["From"] = mailer.sender_address()
    message["To"] = ctx["parent_email"]
    lines = [
        "Bonjour,",
        "",
        (
            f"Le paiement de {euros(ctx['price_cents'])} est confirmé. La séance de "
            f"{ctx['student_name']} est réservée."
        ),
        "",
        f"Coach : {ctx['coach_name']}",
        f"Séance : {ctx['offer_title']} ({ctx['duration_minutes']} min)",
        f"Date : {start:%d/%m/%Y à %H:%M} ({ctx['coach_timezone']})",
        "",
        "Le fichier joint ajoute la séance à un agenda.",
        (
            f"Annulation remboursée en totalité jusqu'au "
            f"{ctx['refundable_until'].astimezone(zone(ctx['coach_timezone'])):%d/%m/%Y à %H:%M}."
        ),
        "",
        "Le Cercle · structure esport League of Legends",
    ]
    message.set_content("\n".join(lines))
    message.add_alternative(_parent_html(lines, None), subtype="html")
    message.add_attachment(
        build_ics(ctx, include_contact=False).encode(),
        maintype="text",
        subtype="calendar",
        filename="seance-coaching.ics",
    )
    try:
        mailer.deliver(message)
    except mailer.MailError as error:
        logger.warning("Coaching : confirmation au représentant légal refusée : %s", error)


_SENDERS = {
    "confirmed": _send_confirmed,
    "cancelled": _send_cancelled,
    "refunded": _send_refunded,
    "reminder": _send_reminder,
    "alert": _send_alert,
    "parent_request": _send_parent_request,
}


# --- Fichier .ics --------------------------------------------------------------------------


def _ics_escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def _ics_time(moment: datetime) -> str:
    return moment.astimezone(UTC).strftime("%Y%m%dT%H%M%SZ")


def _fold(line: str) -> str:
    """Lignes de 75 octets au plus (RFC 5545), suite précédée d'une espace."""
    encoded = line.encode()
    if len(encoded) <= 75:
        return line
    parts, current = [], b""
    for char in line:
        piece = char.encode()
        if len(current) + len(piece) > (75 if not parts else 74):
            parts.append(current.decode())
            current = b""
        current += piece
    parts.append(current.decode())
    return "\r\n ".join(parts)


def build_ics(ctx: Mapping[str, Any], *, include_contact: bool = True) -> str:
    """Événement d'agenda de la séance (heures en UTC, lues dans le fuseau de chacun)."""
    description = [f"{ctx['offer_title']} ({ctx['duration_minutes']} min) avec {ctx['coach_name']}"]
    if include_contact:
        description += _contact_lines(ctx, "fr")
    page = _site(f"/coaching/reservation/{ctx['id']}")
    if page:
        description.append(page)
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Le Cercle//Coaching//FR",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        "BEGIN:VEVENT",
        f"UID:coaching-{ctx['id']}@le-cercle",
        f"DTSTAMP:{_ics_time(datetime.now(UTC))}",
        f"DTSTART:{_ics_time(ctx['starts_at'])}",
        f"DTEND:{_ics_time(ctx['ends_at'])}",
        f"SUMMARY:{_ics_escape('Coaching LoL - ' + ctx['offer_title'] + ' - ' + ctx['coach_name'])}",
        f"DESCRIPTION:{_ics_escape(chr(10).join(description))}",
    ]
    if include_contact and ctx.get("visio_url"):
        lines.append(f"LOCATION:{_ics_escape(ctx['visio_url'])}")
    if page:
        lines.append(f"URL:{page}")
    lines += [
        "BEGIN:VALARM",
        "ACTION:DISPLAY",
        "DESCRIPTION:Séance de coaching",
        f"TRIGGER:-PT{int(timedelta(hours=1).total_seconds() // 60)}M",
        "END:VALARM",
        "END:VEVENT",
        "END:VCALENDAR",
    ]
    return "\r\n".join(_fold(line) for line in lines) + "\r\n"
