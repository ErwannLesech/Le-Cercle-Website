"""Message Discord « actualité à confirmer » : contenu, mentions et configuration. Aucun réseau réel."""

from typing import Any
from uuid import UUID

import httpx
import pytest

from app.core.config import settings
from app.services import discord_bot, notifications

POST: dict[str, Any] = {
    "id": UUID("8f14e45f-ceea-467a-9f4e-0d6a5c1a2b3c"),
    "title": "Mon récit de la finale",
    "author": "Kaï",
    "format": "article",
    "category": "Compétition",
    "excerpt": "@everyone venez voir",
    "body": "Texte",
}


@pytest.fixture(autouse=True)
def _settings(monkeypatch: pytest.MonkeyPatch) -> None:
    for name, value in {
        "discord_bot_token": "jeton-secret",
        "discord_moderation_channel_id": "987654321098765432",
        "discord_moderation_role_ids": "111, 222,abc,111",
        "site_url": "https://le-cercle.example",
    }.items():
        monkeypatch.setattr(settings, name, value)


def test_roles_a_mentionner_filtres_et_sans_doublon() -> None:
    assert settings.moderation_role_ids == ["111", "222"]


def test_message_cite_l_extrait_et_n_autorise_que_les_roles_voulus() -> None:
    message = discord_bot.build_moderation_message(POST)
    assert message["content"].startswith("<@&111> <@&222>")
    assert message["allowed_mentions"] == {"parse": [], "roles": ["111", "222"]}
    embed = message["embeds"][0]
    assert embed["title"] == "Mon récit de la finale"
    assert embed["description"] == "> @everyone venez voir"  # texte d'auteur : jamais interprété
    assert embed["url"] == f"https://le-cercle.example/admin/actualites/{POST['id']}"
    assert {f["name"] for f in embed["fields"]} == {"Auteur", "Format", "Catégorie"}


def test_sans_role_ni_site_le_message_reste_valide(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "discord_moderation_role_ids", "")
    monkeypatch.setattr(settings, "site_url", "")
    message = discord_bot.build_moderation_message({**POST, "category": None, "author": None})
    assert "content" not in message and "url" not in message["embeds"][0]
    assert message["allowed_mentions"] == {"parse": [], "roles": []}


def test_envoi_dans_le_salon_de_moderation() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={})

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        discord_bot.send_post_for_review(POST, client=client)
    assert seen[0].url.path.endswith("/channels/987654321098765432/messages")
    assert seen[0].headers["Authorization"] == "Bot jeton-secret"


def test_sans_salon_configure_rien_n_est_envoye(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "discord_moderation_channel_id", "")
    assert discord_bot.is_moderation_configured() is False

    def boom(*_: object, **__: object) -> None:
        raise AssertionError("aucun envoi attendu")

    monkeypatch.setattr(discord_bot, "send_post_for_review", boom)
    notifications.notify_post_for_review(POST)  # ne lève pas


def test_un_echec_discord_ne_remonte_pas(monkeypatch: pytest.MonkeyPatch) -> None:
    def refuse(*_: object, **__: object) -> None:
        raise discord_bot.DiscordBotError("HTTP 403")

    monkeypatch.setattr(discord_bot, "send_post_for_review", refuse)
    notifications.notify_post_for_review(POST)  # ne lève pas
