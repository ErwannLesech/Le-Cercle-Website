"""Notifications de candidature : bot Discord, email, orchestration. Aucun réseau réel."""

import smtplib
from collections.abc import Mapping
from datetime import UTC, datetime
from email.message import EmailMessage
from typing import Any, ClassVar, Self
from uuid import UUID

import httpx
import pytest

from app.core.config import settings
from app.services import discord_bot, mailer, notifications

APPLICATION: dict[str, Any] = {
    "id": UUID("8f14e45f-ceea-467a-9f4e-0d6a5c1a2b3c"),
    "role_sought": "player",
    "handle": "Nova",
    "contact": "nova@example.com",
    "motivation": "Support depuis trois saisons.\n\nJe cherche une structure sérieuse.",
    "link": "https://www.op.gg/summoners/euw/Nova-EUW",
    "created_at": datetime(2026, 9, 20, 14, 30, tzinfo=UTC),
}


@pytest.fixture(autouse=True)
def _channels(monkeypatch: pytest.MonkeyPatch) -> None:
    for name, value in {
        "discord_bot_token": "jeton-secret",
        "discord_recruitment_channel_id": "123456789012345678",
        "discord_recruitment_role_id": "",
        "discord_recruitment_head_role_id": "",
        "site_url": "",
        "smtp_host": "smtp.example.com",
        "smtp_port": 587,
        "smtp_security": "starttls",
        "smtp_user": "bot@example.com",
        "smtp_password": "mot-de-passe",
        "smtp_from": "",
        "recruitment_email_to": "recrutement@example.com, aton@example.com",
    }.items():
        monkeypatch.setattr(settings, name, value)


# --- Bot Discord ----------------------------------------------------------


def discord_client(handler: Any) -> httpx.Client:
    return httpx.Client(transport=httpx.MockTransport(handler))


def test_message_discord_lisible_et_sans_mention_possible() -> None:
    message = discord_bot.build_message(APPLICATION)
    (embed,) = message["embeds"]
    assert embed["title"] == "Nouvelle candidature - Joueur"
    # La motivation est citée ligne par ligne, saut de ligne vide compris.
    assert embed["description"] == (
        "> Support depuis trois saisons.\n>\n> Je cherche une structure sérieuse."
    )
    assert embed["author"]["name"] == "LE CERCLE · RECRUTEMENT"
    assert {f["name"]: f["value"] for f in embed["fields"]} == {
        "Poste visé": "🎮 Joueur",
        "Pseudo": "Nova",
        "Contact": "nova@example.com",
        "Lien": "https://www.op.gg/summoners/euw/Nova-EUW",
    }
    assert embed["footer"]["text"] == "Candidature 8f14e45f"
    assert embed["timestamp"] == "2026-09-20T14:30:00+00:00"
    # Rien de ce que tape le candidat ne doit pouvoir mentionner quelqu'un.
    assert message["allowed_mentions"] == {"parse": [], "roles": []}
    assert "content" not in message


def test_lien_absent_pas_de_champ_lien() -> None:
    message = discord_bot.build_message({**APPLICATION, "link": None, "role_sought": "coach"})
    assert [f["name"] for f in message["embeds"][0]["fields"]] == [
        "Poste visé",
        "Pseudo",
        "Contact",
    ]


def test_role_a_mentionner_seule_mention_autorisee(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "discord_recruitment_role_id", "998877665544332211")
    message = discord_bot.build_message(APPLICATION)
    assert message["content"].startswith("<@&998877665544332211>")
    assert message["allowed_mentions"] == {"parse": [], "roles": ["998877665544332211"]}


def test_chef_recruteur_et_recruteur_mentionnes_ensemble(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "discord_recruitment_head_role_id", "111111111111111111")
    monkeypatch.setattr(settings, "discord_recruitment_role_id", "222222222222222222")
    message = discord_bot.build_message(APPLICATION)
    assert message["content"].startswith("<@&111111111111111111> <@&222222222222222222>")
    assert message["allowed_mentions"] == {
        "parse": [],
        "roles": ["111111111111111111", "222222222222222222"],
    }


def test_un_seul_role_configure_ou_le_meme_deux_fois(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "discord_recruitment_head_role_id", "111111111111111111")
    assert discord_bot.build_message(APPLICATION)["allowed_mentions"]["roles"] == [
        "111111111111111111"
    ]
    monkeypatch.setattr(settings, "discord_recruitment_role_id", "111111111111111111")
    assert discord_bot.build_message(APPLICATION)["allowed_mentions"]["roles"] == [
        "111111111111111111"
    ]


def test_le_texte_du_candidat_ne_peut_pas_mentionner(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "discord_recruitment_head_role_id", "111111111111111111")
    message = discord_bot.build_message(
        {**APPLICATION, "motivation": "@everyone <@&999999999999999999> salut, vraiment"}
    )
    assert message["allowed_mentions"]["parse"] == []
    assert message["allowed_mentions"]["roles"] == ["111111111111111111"]


def test_identifiant_de_role_invalide_ignore(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "discord_recruitment_role_id", "everyone")
    message = discord_bot.build_message(APPLICATION)
    assert "content" not in message and message["allowed_mentions"]["roles"] == []


def test_configuration_du_bot(monkeypatch: pytest.MonkeyPatch) -> None:
    assert discord_bot.is_configured()
    monkeypatch.setattr(settings, "discord_bot_token", "")
    assert not discord_bot.is_configured()
    monkeypatch.setattr(settings, "discord_bot_token", "jeton")
    monkeypatch.setattr(settings, "discord_recruitment_channel_id", "../../users/@me")
    assert not discord_bot.is_configured()  # l'identifiant entre dans l'adresse d'API


def test_publication_dans_le_salon_avec_le_jeton_du_bot() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={"id": "1"})

    discord_bot.send_application(APPLICATION, discord_client(handler))
    (request,) = seen
    assert request.method == "POST"
    assert request.url.path == "/api/v10/channels/123456789012345678/messages"
    assert request.headers["Authorization"] == "Bot jeton-secret"
    assert request.headers["User-Agent"].startswith("DiscordBot (")
    assert b"Nouvelle candidature" in request.content


def test_erreur_discord_expliquee_sans_reveler_le_jeton() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(403, json={"message": "Missing Access", "code": 50001})

    with pytest.raises(discord_bot.DiscordBotError) as raised:
        discord_bot.send_application(APPLICATION, discord_client(handler))
    assert "403" in str(raised.value) and "Missing Access" in str(raised.value)
    assert "jeton-secret" not in str(raised.value)


def test_reponse_d_erreur_sans_json_et_reseau_coupe() -> None:
    with pytest.raises(discord_bot.DiscordBotError, match="HTTP 502"):
        discord_bot.send_application(
            APPLICATION, discord_client(lambda request: httpx.Response(502, text="<html>"))
        )

    def offline(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("réseau coupé")

    with pytest.raises(discord_bot.DiscordBotError, match="injoignable"):
        discord_bot.send_application(APPLICATION, discord_client(offline))


def test_limite_de_debit_discord_une_seule_nouvelle_tentative(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    waits: list[float] = []
    monkeypatch.setattr(discord_bot.time, "sleep", waits.append)
    calls = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        if calls == 1:
            return httpx.Response(429, headers={"Retry-After": "2"}, json={"message": "slow"})
        return httpx.Response(200, json={})

    discord_bot.send_application(APPLICATION, discord_client(handler))
    assert calls == 2 and waits == [2.0]


def test_limite_de_debit_trop_longue_abandonnee(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(discord_bot.time, "sleep", lambda seconds: pytest.fail("attente"))
    with pytest.raises(discord_bot.DiscordBotError, match="429"):
        discord_bot.send_application(
            APPLICATION,
            discord_client(
                lambda request: httpx.Response(
                    429, headers={"Retry-After": "600"}, json={"message": "slow"}
                )
            ),
        )


# --- Email ------------------------------------------------------------------


class FakeSMTP:
    """Remplace smtplib.SMTP / SMTP_SSL : garde une trace de ce que le code lui demande."""

    instances: ClassVar[list["FakeSMTP"]] = []

    def __init__(self, host: str, port: int, **kwargs: Any) -> None:
        self.host, self.port, self.kwargs = host, port, kwargs
        self.calls: list[str] = []
        self.sent: list[EmailMessage] = []
        FakeSMTP.instances.append(self)

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *exc: object) -> None:
        self.calls.append("quit")

    def starttls(self, **kwargs: Any) -> None:
        self.calls.append("starttls")

    def login(self, user: str, password: str) -> None:
        self.calls.append(f"login:{user}:{password}")

    def send_message(self, message: EmailMessage) -> None:
        self.calls.append("send")
        self.sent.append(message)


@pytest.fixture
def fake_smtp(monkeypatch: pytest.MonkeyPatch) -> type[FakeSMTP]:
    FakeSMTP.instances = []
    monkeypatch.setattr(mailer.smtplib, "SMTP", FakeSMTP)
    monkeypatch.setattr(mailer.smtplib, "SMTP_SSL", FakeSMTP)
    return FakeSMTP


def test_email_complet_avec_repondre_a_quand_le_contact_est_un_email() -> None:
    message = mailer.build_email(APPLICATION)
    assert message["Subject"] == "[Le Cercle] Nouvelle candidature - Joueur (Nova)"
    assert message["From"] == "bot@example.com"  # à défaut de SMTP_FROM : l'identifiant SMTP
    assert message["To"] == "recrutement@example.com, aton@example.com"
    assert message["Reply-To"] == "nova@example.com"
    body = message.get_body(("plain",)).get_content()
    for expected in ("Rôle visé : Joueur", "Pseudo    : Nova", "op.gg/summoners", "trois saisons"):
        assert expected in body
    assert "20.09.2026 à 14:30 UTC" in body and "candidature 8f14e45f" in body


def test_pas_de_repondre_a_quand_le_contact_est_un_pseudo_discord(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "smtp_from", "Le Cercle <recrutement@lecercle.example>")
    message = mailer.build_email({**APPLICATION, "contact": "nova#0001", "link": None})
    assert message["Reply-To"] is None
    assert message["From"] == "Le Cercle <recrutement@lecercle.example>"
    assert "Lien" not in message.get_body(("plain",)).get_content()


def test_email_html_en_plus_du_texte_brut() -> None:
    message = mailer.build_email(APPLICATION)
    assert message.get_content_type() == "multipart/alternative"
    html = message.get_body(("html",)).get_content()
    for expected in (
        "Nouvelle candidature",
        "Nova",
        "Joueur",
        "trois saisons",
        'href="mailto:nova@example.com"',
        'href="https://www.op.gg/summoners/euw/Nova-EUW"',
        "candidature 8f14e45f",
    ):
        assert expected in html


def test_email_html_echappe_tout_ce_que_saisit_le_candidat() -> None:
    hostile = {
        **APPLICATION,
        "handle": "<script>alert(1)</script>",
        "contact": '"><img src=x onerror=alert(1)>',
        "motivation": "<b>gras</b> & <a href='javascript:alert(1)'>clic</a>\nligne 2",
        "link": "javascript:alert(1)",
    }
    html = mailer.build_email(hostile).get_body(("html",)).get_content()
    for forbidden in ("<script>", "<img", "<b>gras", "<a href='javascript"):
        assert forbidden not in html
    assert "&lt;script&gt;" in html and "&amp;" in html and "ligne 2" in html
    # Un lien qui n'est pas en http(s) s'affiche mais n'est jamais cliquable.
    assert 'href="javascript:' not in html


def test_email_html_sans_lien_ni_email_pas_de_boutons() -> None:
    html = mailer.build_html(
        {**APPLICATION, "link": None, "contact": "nova#0001"}, "Coach", "20.09.2026 à 14:30 UTC"
    )
    assert "mailto:" not in html and "Répondre à" not in html


def test_email_html_lien_du_site_si_configure(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "site_url", "https://lecercle.example/")
    html = mailer.build_email(APPLICATION).get_body(("html",)).get_content()
    assert 'href="https://lecercle.example"' in html


def test_pseudo_avec_caracteres_speciaux_dans_l_objet() -> None:
    message = mailer.build_email({**APPLICATION, "handle": "Néo ☆ Prime"})
    assert str(message["Subject"]).endswith("(Néo ☆ Prime)")
    message.as_bytes()  # se sérialise (encodage RFC 2047 de l'objet) sans erreur


def test_un_retour_a_la_ligne_dans_un_en_tete_est_refuse_par_la_bibliotheque() -> None:
    # Garde-fou de dernier recours : pseudo et contact sont déjà mis sur une ligne par le modèle.
    with pytest.raises(ValueError):
        mailer.build_email({**APPLICATION, "handle": "Nova\nBcc: autre@example.com"})


def test_envoi_starttls_avec_identifiants(fake_smtp: type[FakeSMTP]) -> None:
    mailer.send_application(APPLICATION)
    (server,) = fake_smtp.instances
    assert (server.host, server.port) == ("smtp.example.com", 587)
    assert server.calls == ["starttls", "login:bot@example.com:mot-de-passe", "send", "quit"]
    assert server.kwargs["timeout"] == mailer.TIMEOUT_SECONDS


def test_envoi_ssl_et_sans_authentification(
    fake_smtp: type[FakeSMTP], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "smtp_security", "ssl")
    monkeypatch.setattr(settings, "smtp_user", "")
    monkeypatch.setattr(settings, "smtp_from", "recrutement@lecercle.example")
    mailer.send_application(APPLICATION)
    (server,) = fake_smtp.instances
    assert server.calls == ["send", "quit"]
    assert "context" in server.kwargs  # SMTP_SSL vérifie le certificat du serveur


def test_echec_smtp_leve_une_erreur_de_mail_sans_reveler_le_mot_de_passe(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def refuse(*args: object, **kwargs: object) -> None:
        raise smtplib.SMTPAuthenticationError(535, b"identifiants refuses")

    monkeypatch.setattr(mailer.smtplib, "SMTP", refuse)
    with pytest.raises(mailer.MailError) as raised:
        mailer.send_application(APPLICATION)
    assert "mot-de-passe" not in str(raised.value)

    def unreachable(*args: object, **kwargs: object) -> None:
        raise ConnectionRefusedError("connexion refusée")

    monkeypatch.setattr(mailer.smtplib, "SMTP", unreachable)
    with pytest.raises(mailer.MailError):
        mailer.send_application(APPLICATION)


def test_configuration_de_l_email(monkeypatch: pytest.MonkeyPatch) -> None:
    assert mailer.is_configured()
    monkeypatch.setattr(settings, "smtp_from", "recrutement@lecercle.example")
    monkeypatch.setattr(settings, "smtp_user", "")  # relais sans authentification : autorisé
    assert mailer.is_configured()


@pytest.mark.parametrize(
    "missing",
    [
        {"smtp_host": ""},
        {"recruitment_email_to": " , "},
        {"smtp_user": "", "smtp_from": ""},  # aucun expéditeur
    ],
)
def test_email_desactive_quand_un_reglage_indispensable_manque(
    monkeypatch: pytest.MonkeyPatch, missing: dict[str, str]
) -> None:
    for name, value in missing.items():
        monkeypatch.setattr(settings, name, value)
    assert not mailer.is_configured()


# --- Orchestration ----------------------------------------------------------


def recording_channels(
    monkeypatch: pytest.MonkeyPatch, *, discord_fails: bool = False, active: bool = True
) -> list[str]:
    sent: list[str] = []

    def discord(application: Mapping[str, Any]) -> None:
        if discord_fails:
            raise discord_bot.DiscordBotError("HTTP 403")
        sent.append("discord")

    def email(application: Mapping[str, Any]) -> None:
        sent.append("email")

    monkeypatch.setattr(
        notifications,
        "CHANNELS",
        (("Discord", lambda: active, discord), ("email", lambda: active, email)),
    )
    return sent


def test_les_deux_canaux_sont_prevenus(monkeypatch: pytest.MonkeyPatch) -> None:
    sent = recording_channels(monkeypatch)
    notifications.notify_new_application(APPLICATION)
    assert sent == ["discord", "email"]


def test_la_panne_de_discord_n_empeche_pas_l_email(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    sent = recording_channels(monkeypatch, discord_fails=True)
    with caplog.at_level("INFO", logger="uvicorn.error"):
        notifications.notify_new_application(APPLICATION)
    assert sent == ["email"]
    assert "notification Discord échouée : HTTP 403" in caplog.text


def test_une_erreur_inattendue_n_empeche_pas_l_autre_canal(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    sent: list[str] = []

    def broken(application: Mapping[str, Any]) -> None:
        raise KeyError("champ manquant")

    monkeypatch.setattr(
        notifications,
        "CHANNELS",
        (
            ("Discord", lambda: True, broken),
            ("email", lambda: True, lambda application: sent.append("email")),
        ),
    )
    notifications.notify_new_application(APPLICATION)
    assert sent == ["email"]


def test_aucun_canal_configure_est_signale_dans_les_logs(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    sent = recording_channels(monkeypatch, active=False)
    with caplog.at_level("WARNING", logger="uvicorn.error"):
        notifications.notify_new_application(APPLICATION)
    assert sent == [] and "aucune notification n'est configurée" in caplog.text
