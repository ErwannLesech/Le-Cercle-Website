"""
Seuil de sécurité du classement et trace anonyme des connexions.

La logique du seuil et le message Discord se testent sans base ni réseau ; le refus d'une liaison
et le log de connexion, eux, passent par l'API (PostgreSQL requis, comme les autres tests d'API).
"""

import json
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.services import capacity, discord_bot, riot_api, riot_queue

from .conftest import ADMIN_ID, MEMBER_ID, requires_postgres, sign_in


@pytest.fixture(autouse=True)
def _reglages(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "ladder_max_accounts", 10)
    monkeypatch.setattr(settings, "ladder_alert_percent", 80)
    monkeypatch.setattr(settings, "admin_discord_ids", ADMIN_ID)
    monkeypatch.setattr(settings, "discord_bot_token", "jeton-secret")
    monkeypatch.setattr(settings, "discord_moderation_channel_id", "123456789012345678")
    monkeypatch.setattr(settings, "site_url", "")
    monkeypatch.setattr(capacity, "_announced_level", capacity.LEVEL_OK)


@pytest.fixture
def alerts(monkeypatch: pytest.MonkeyPatch) -> list[dict[str, Any]]:
    sent: list[dict[str, Any]] = []
    monkeypatch.setattr(discord_bot, "send_capacity_alert", lambda **kwargs: sent.append(kwargs))
    return sent


# --- Paliers ------------------------------------------------------------------


@pytest.mark.parametrize(
    ("count", "level"),
    [
        (0, capacity.LEVEL_OK),
        (7, capacity.LEVEL_OK),
        (8, capacity.LEVEL_WARNING),  # 80 % de 10
        (9, capacity.LEVEL_WARNING),
        (10, capacity.LEVEL_FULL),
        (25, capacity.LEVEL_FULL),
    ],
)
def test_paliers_du_seuil(count: int, level: int) -> None:
    assert capacity.level_for(count) == level


def test_seuil_a_zero_desactive_tout(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "ladder_max_accounts", 0)
    assert capacity.level_for(10_000) == capacity.LEVEL_OK


def test_palier_d_alerte_arrondi_au_superieur(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "ladder_max_accounts", 7)  # 80 % de 7 = 5,6 : alerte à 6
    assert capacity.level_for(5) == capacity.LEVEL_OK
    assert capacity.level_for(6) == capacity.LEVEL_WARNING


# --- Alertes ------------------------------------------------------------------


def test_une_alerte_par_palier_franchi(alerts: list[dict[str, Any]]) -> None:
    capacity.report(5)
    assert alerts == []
    capacity.report(8)
    capacity.report(9)  # même palier : pas de second message
    assert alerts == [{"full": False, "count": 8, "limit": 10}]
    capacity.report(10)
    capacity.report(10)
    assert alerts[-1] == {"full": True, "count": 10, "limit": 10}
    assert len(alerts) == 2


def test_redescendre_rearme_l_alerte(alerts: list[dict[str, Any]]) -> None:
    capacity.report(8)
    capacity.report(3)
    capacity.report(8)
    assert len(alerts) == 2


def test_pas_d_alerte_discord_sans_salon_configure(
    alerts: list[dict[str, Any]], monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setattr(settings, "discord_moderation_channel_id", "")
    with caplog.at_level("WARNING", logger="uvicorn.error"):
        capacity.report(10)
    assert alerts == []
    assert "seuil atteint" in caplog.text  # le log, lui, prévient toujours


def test_la_panne_de_discord_ne_fait_rien_remonter(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    def broken(**kwargs: Any) -> None:
        raise discord_bot.DiscordBotError("HTTP 403")

    monkeypatch.setattr(discord_bot, "send_capacity_alert", broken)
    with caplog.at_level("WARNING", logger="uvicorn.error"):
        capacity.report(9)
    assert "alerte Discord échouée : HTTP 403" in caplog.text


def test_message_discord_mentionne_les_administrateurs_et_personne_d_autre(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "admin_discord_ids", f"{ADMIN_ID}, pas-un-id")
    message = discord_bot.build_capacity_message(full=False, count=8, limit=10)
    assert message["content"] == f"<@{ADMIN_ID}>"
    assert message["allowed_mentions"] == {"parse": [], "users": [ADMIN_ID]}
    (embed,) = message["embeds"]
    assert "approche" in embed["title"] and "8" in embed["description"]
    assert embed["fields"] == [{"name": "Comptes", "value": "8 / 10", "inline": True}]


def test_message_discord_classement_plein() -> None:
    (embed,) = discord_bot.build_capacity_message(full=True, count=10, limit=10)["embeds"]
    assert "plein" in embed["title"] and "LADDER_MAX_ACCOUNTS" in embed["description"]


def test_publication_dans_le_salon_de_moderation() -> None:
    import httpx

    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={"id": "1"})

    discord_bot.send_capacity_alert(
        full=True, count=10, limit=10, client=httpx.Client(transport=httpx.MockTransport(handler))
    )
    (request,) = seen
    assert request.url.path == "/api/v10/channels/123456789012345678/messages"
    assert json.loads(request.content)["allowed_mentions"]["users"] == [ADMIN_ID]


# --- Refus d'une liaison et logs (API, PostgreSQL requis) -------------------------


@pytest.fixture
def riot_simule(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "riot_api_key", "RGAPI-test")
    monkeypatch.setattr(
        riot_api,
        "find_account",
        lambda game_name, tag_line, **_: {
            "puuid": f"puuid-{game_name.lower()}",
            "gameName": game_name,
            "tagLine": tag_line,
        },
    )
    monkeypatch.setattr(
        riot_queue,
        "submit",
        lambda scope, **kwargs: riot_queue.Job("test1234", scope, None, False, ""),
    )


@requires_postgres
def test_liaison_refusee_quand_le_seuil_est_atteint(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    riot_simule: None,
    alerts: list[dict[str, Any]],
) -> None:
    monkeypatch.setattr(settings, "ladder_max_accounts", 2)
    monkeypatch.setattr(settings, "discord_ladder_max_accounts_per_person", 5)
    sign_in(client, monkeypatch, MEMBER_ID, "Membre")
    assert (
        client.post("/api/players/me/riot-accounts", json={"riot_id": "Un#EUW"}).status_code == 201
    )
    # Le palier d'alerte (80 % de 2, arrondi à 2) est atteint en même temps que le seuil.
    assert (
        client.post("/api/players/me/riot-accounts", json={"riot_id": "Deux#EUW"}).status_code
        == 201
    )
    refused = client.post("/api/players/me/riot-accounts", json={"riot_id": "Trois#EUW"})
    assert refused.status_code == 503
    assert refused.json()["detail"] == capacity.FULL_MESSAGE
    assert [alert["full"] for alert in alerts] == [True]
    assert len(client.get("/api/players/me").json()["accounts"]) == 2


@requires_postgres
def test_l_administration_n_est_jamais_bloquee_par_le_seuil(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, riot_simule: None
) -> None:
    monkeypatch.setattr(settings, "ladder_max_accounts", 1)
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    for name in ("Un", "Deux"):
        response = client.post("/api/admin/accounts", json={"riot_id": f"{name}#EUW"})
        assert response.status_code == 201, response.text


@requires_postgres
def test_connexion_et_inscription_tracees_sans_donnee_personnelle(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    with caplog.at_level("INFO", logger="uvicorn.error"):
        sign_in(client, monkeypatch, MEMBER_ID, "Pseudo Secret")
        client.post("/api/auth/logout")
        sign_in(client, monkeypatch, MEMBER_ID, "Pseudo Secret")
    lines = [r.getMessage() for r in caplog.records if "membre" in r.getMessage()]
    assert lines == [
        "Inscription membre | comptes membres : 1",
        "Connexion membre | comptes membres : 1",
    ]
    assert MEMBER_ID not in caplog.text and "Pseudo Secret" not in caplog.text
