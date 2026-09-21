"""
Suivi Twitch EventSub : signature des notifications, webhook, abonnements. Les appels à
Twitch sont simulés (httpx.MockTransport) ; le webhook et le suivi qui touchent la base
demandent PostgreSQL (cf. TEST_DATABASE_URL).
"""

import hashlib
import hmac
import json
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.services import twitch

from .conftest import ADMIN_ID, requires_postgres, sign_in

SECRET = "secret-de-test-eventsub"
CALLBACK = "https://cercle.example/api/twitch/eventsub"
USER_ID = "4242"


@pytest.fixture(autouse=True)
def configured(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "twitch_client_id", "client-id")
    monkeypatch.setattr(settings, "twitch_client_secret", "client-secret")
    monkeypatch.setattr(settings, "twitch_eventsub_secret", SECRET)
    monkeypatch.setattr(settings, "twitch_eventsub_callback_url", CALLBACK)
    monkeypatch.setattr(twitch, "_token", None)


def signed_headers(
    body: bytes, message_type: str, *, at: datetime | None = None, secret: str = SECRET
) -> dict[str, str]:
    message_id = "msg-1"
    timestamp = (at or datetime.now(UTC)).strftime("%Y-%m-%dT%H:%M:%S.123456789Z")
    digest = hmac.new(
        secret.encode(), message_id.encode() + timestamp.encode() + body, hashlib.sha256
    )
    return {
        "twitch-eventsub-message-id": message_id,
        "twitch-eventsub-message-timestamp": timestamp,
        "twitch-eventsub-message-signature": f"sha256={digest.hexdigest()}",
        "twitch-eventsub-message-type": message_type,
        "content-type": "application/json",
    }


# --- Configuration et signature (aucune base requise) ---


def test_suivi_actif_quand_tout_est_renseigne() -> None:
    assert twitch.is_configured()


@pytest.mark.parametrize(
    "missing",
    [
        "twitch_client_id",
        "twitch_client_secret",
        "twitch_eventsub_secret",
        "twitch_eventsub_callback_url",
    ],
)
def test_suivi_inactif_des_qu_un_reglage_manque(
    monkeypatch: pytest.MonkeyPatch, missing: str
) -> None:
    monkeypatch.setattr(settings, missing, "")
    assert not twitch.is_configured()


def test_valeur_d_exemple_ne_compte_pas_comme_identifiant(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "twitch_client_secret", "changeme")
    assert not twitch.is_configured()


def test_callback_http_refuse(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "twitch_eventsub_callback_url", "http://cercle.example/x")
    assert not twitch.is_configured()


def test_signature_valide_acceptee() -> None:
    body = b'{"a": 1}'
    headers = signed_headers(body, "notification")
    assert twitch.verify_signature(
        headers["twitch-eventsub-message-id"],
        headers["twitch-eventsub-message-timestamp"],
        body,
        headers["twitch-eventsub-message-signature"],
    )


@pytest.mark.parametrize("tamper", ["body", "secret", "old", "empty"])
def test_signature_falsifiee_ou_perimee_refusee(tamper: str) -> None:
    body = b'{"a": 1}'
    at = datetime.now(UTC) - timedelta(minutes=11) if tamper == "old" else None
    headers = signed_headers(
        body, "notification", at=at, secret="autre" if tamper == "secret" else SECRET
    )
    signature = "" if tamper == "empty" else headers["twitch-eventsub-message-signature"]
    sent = b'{"a": 2}' if tamper == "body" else body
    assert not twitch.verify_signature(
        headers["twitch-eventsub-message-id"],
        headers["twitch-eventsub-message-timestamp"],
        sent,
        signature,
    )


def test_sans_secret_configure_tout_est_refuse(monkeypatch: pytest.MonkeyPatch) -> None:
    body = b"{}"
    headers = signed_headers(body, "notification", secret="")
    monkeypatch.setattr(settings, "twitch_eventsub_secret", "")
    assert not twitch.verify_signature(
        headers["twitch-eventsub-message-id"],
        headers["twitch-eventsub-message-timestamp"],
        body,
        headers["twitch-eventsub-message-signature"],
    )


# --- Appels à Twitch (simulés) ---


def fake_twitch(
    monkeypatch: pytest.MonkeyPatch, handler: Callable[[httpx.Request], httpx.Response]
) -> list[httpx.Request]:
    """Remplace le client HTTP ; renvoie la liste des requêtes reçues."""
    seen: list[httpx.Request] = []

    def respond(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        if request.url.host == "id.twitch.tv":
            return httpx.Response(200, json={"access_token": "jeton", "expires_in": 3600})
        return handler(request)

    monkeypatch.setattr(
        twitch, "_session", lambda: httpx.Client(transport=httpx.MockTransport(respond))
    )
    return seen


def test_abonnement_aux_deux_evenements(monkeypatch: pytest.MonkeyPatch) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["authorization"] == "Bearer jeton"
        assert request.headers["client-id"] == "client-id"
        body = json.loads(request.content)
        assert body["condition"] == {"broadcaster_user_id": USER_ID}
        assert body["transport"] == {"method": "webhook", "callback": CALLBACK, "secret": SECRET}
        return httpx.Response(202, json={"data": [{"id": f"sub-{body['type']}"}]})

    seen = fake_twitch(monkeypatch, handler)
    assert twitch.subscribe_stream_events(USER_ID) == ("sub-stream.online", "sub-stream.offline")
    assert len([r for r in seen if r.url.host == "id.twitch.tv"]) == 1  # jeton réutilisé


def test_abonnement_deja_existant_est_retrouve(monkeypatch: pytest.MonkeyPatch) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "POST":
            return httpx.Response(409, json={"message": "subscription already exists"})
        return httpx.Response(
            200, json={"data": [{"id": "deja", "condition": {"broadcaster_user_id": USER_ID}}]}
        )

    fake_twitch(monkeypatch, handler)
    assert twitch.subscribe(USER_ID, twitch.ONLINE) == "deja"


def test_abonnement_a_moitie_annule_si_le_second_echoue(monkeypatch: pytest.MonkeyPatch) -> None:
    deleted: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "DELETE":
            deleted.append(request.url.params["id"])
            return httpx.Response(204)
        if json.loads(request.content)["type"] == twitch.ONLINE:
            return httpx.Response(202, json={"data": [{"id": "online-1"}]})
        return httpx.Response(400, json={"message": "callback injoignable"})

    fake_twitch(monkeypatch, handler)
    with pytest.raises(twitch.TwitchError, match="callback injoignable"):
        twitch.subscribe_stream_events(USER_ID)
    assert deleted == ["online-1"]


def test_jeton_refuse_renouvele_une_fois(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = {"helix": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["helix"] += 1
        if calls["helix"] == 1:
            return httpx.Response(401, json={"message": "Invalid OAuth token"})
        return httpx.Response(200, json={"data": [{"id": USER_ID}]})

    seen = fake_twitch(monkeypatch, handler)
    assert twitch.find_user_id("mayu_lol") == USER_ID
    assert len([r for r in seen if r.url.host == "id.twitch.tv"]) == 2


def test_chaine_introuvable_et_twitch_injoignable(monkeypatch: pytest.MonkeyPatch) -> None:
    fake_twitch(monkeypatch, lambda request: httpx.Response(200, json={"data": []}))
    assert twitch.find_user_id("personne") is None

    def down(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("réseau coupé")

    monkeypatch.setattr(twitch, "_token", None)
    monkeypatch.setattr(
        twitch, "_session", lambda: httpx.Client(transport=httpx.MockTransport(down))
    )
    with pytest.raises(twitch.TwitchError, match="injoignable"):
        twitch.find_user_id("mayu_lol")


# --- Webhook et suivi avec la base (PostgreSQL requis) ---


@pytest.fixture
def admin(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    return client


def tracked_creator(
    admin: TestClient, monkeypatch: pytest.MonkeyPatch, **overrides: object
) -> dict:
    """Crée un créateur dont la chaîne est (fictivement) suivie : Twitch répond « live »."""

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path.endswith("/users"):
            return httpx.Response(200, json={"data": [{"id": USER_ID}]})
        if path.endswith("/streams"):
            return httpx.Response(200, json={"data": [{"id": "s1"}]})
        if request.method == "POST":
            return httpx.Response(
                202, json={"data": [{"id": f"sub-{json.loads(request.content)['type']}"}]}
            )
        return httpx.Response(204)

    fake_twitch(monkeypatch, handler)
    response = admin.post(
        "/api/admin/creators", json={"handle": "Mayu", "twitch_login": "mayu_lol", **overrides}
    )
    assert response.status_code == 201, response.text
    return response.json()


def notify(
    client: TestClient, sub_type: str, event: dict[str, str], **headers: str
) -> httpx.Response:
    body = json.dumps({"subscription": {"type": sub_type}, "event": event}).encode()
    return client.post(
        "/api/twitch/eventsub",
        content=body,
        headers={**signed_headers(body, "notification"), **headers},
    )


@requires_postgres
def test_creation_abonne_la_chaine_et_lit_son_etat(
    admin: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    created = tracked_creator(admin, monkeypatch)
    assert created["twitch_tracking"] is True
    assert created["is_live"] is True  # déjà en direct au moment de l'ajout
    assert "twitch_user_id" not in admin.get("/api/creators").json()[0]


@requires_postgres
def test_suivi_impossible_n_empeche_pas_l_enregistrement(
    admin: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake_twitch(monkeypatch, lambda request: httpx.Response(200, json={"data": []}))  # inconnue
    response = admin.post("/api/admin/creators", json={"handle": "M", "twitch_login": "inconnue"})
    assert response.status_code == 201 and response.json()["twitch_tracking"] is False

    relance = admin.post(f"/api/admin/creators/{response.json()['id']}/twitch-sync")
    assert relance.status_code == 502 and "introuvable" in relance.json()["detail"]


@requires_postgres
def test_relance_du_suivi_reussit_apres_un_echec(
    admin: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake_twitch(monkeypatch, lambda request: httpx.Response(503, json={"message": "indisponible"}))
    created = admin.post(
        "/api/admin/creators", json={"handle": "M", "twitch_login": "mayu_lol"}
    ).json()
    assert created["twitch_tracking"] is False

    # Twitch de nouveau disponible.
    fake_twitch(
        monkeypatch,
        lambda request: httpx.Response(
            200 if request.method == "GET" else 202,
            json={"data": [{"id": USER_ID if request.url.path.endswith("/users") else "sub-x"}]},
        ),
    )
    relance = admin.post(f"/api/admin/creators/{created['id']}/twitch-sync")
    assert relance.status_code == 200 and relance.json()["twitch_tracking"] is True


@requires_postgres
def test_suppression_desabonne_la_chaine(
    admin: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    created = tracked_creator(admin, monkeypatch)
    deleted: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "DELETE":
            deleted.append(request.url.params["id"])
        return httpx.Response(204)

    fake_twitch(monkeypatch, handler)
    assert admin.delete(f"/api/admin/creators/{created['id']}").status_code == 204
    assert sorted(deleted) == ["sub-stream.offline", "sub-stream.online"]


@requires_postgres
def test_changer_de_chaine_desabonne_l_ancienne_et_suit_la_nouvelle(
    admin: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    created = tracked_creator(admin, monkeypatch)
    deleted: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "DELETE":
            deleted.append(request.url.params["id"])
            return httpx.Response(204)
        if request.url.path.endswith("/users"):
            return httpx.Response(200, json={"data": [{"id": "9999"}]})
        if request.url.path.endswith("/streams"):
            return httpx.Response(200, json={"data": []})
        return httpx.Response(
            202, json={"data": [{"id": f"nouv-{json.loads(request.content)['type']}"}]}
        )

    fake_twitch(monkeypatch, handler)
    response = admin.put(
        f"/api/admin/creators/{created['id']}", json={"handle": "Mayu", "twitch_login": "autre_tv"}
    )
    assert response.status_code == 200, response.text
    assert sorted(deleted) == ["sub-stream.offline", "sub-stream.online"]
    assert response.json()["twitch_tracking"] is True and response.json()["is_live"] is False


@requires_postgres
def test_notifications_de_debut_et_fin_de_live(
    admin: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    tracked_creator(admin, monkeypatch)

    def live() -> bool:
        return admin.get("/api/creators").json()[0]["is_live"]

    assert notify(admin, twitch.OFFLINE, {"broadcaster_user_id": USER_ID}).status_code == 204
    assert live() is False
    assert (
        notify(admin, twitch.ONLINE, {"broadcaster_user_id": USER_ID, "type": "live"}).status_code
        == 204
    )
    assert live() is True
    # Idempotent : la même notification reçue deux fois ne change rien.
    assert (
        notify(admin, twitch.ONLINE, {"broadcaster_user_id": USER_ID, "type": "live"}).status_code
        == 204
    )
    assert live() is True
    notify(admin, twitch.OFFLINE, {"broadcaster_user_id": USER_ID})
    assert live() is False


@requires_postgres
def test_rediffusion_ne_compte_pas_comme_un_live(
    admin: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    tracked_creator(admin, monkeypatch)
    notify(admin, twitch.OFFLINE, {"broadcaster_user_id": USER_ID})
    notify(admin, twitch.ONLINE, {"broadcaster_user_id": USER_ID, "type": "rerun"})
    assert admin.get("/api/creators").json()[0]["is_live"] is False


@requires_postgres
def test_notification_d_une_chaine_inconnue_est_sans_effet(
    admin: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    tracked_creator(admin, monkeypatch)
    notify(admin, twitch.OFFLINE, {"broadcaster_user_id": USER_ID})
    assert (
        notify(admin, twitch.ONLINE, {"broadcaster_user_id": "1", "type": "live"}).status_code
        == 204
    )
    assert admin.get("/api/creators").json()[0]["is_live"] is False


@requires_postgres
def test_verification_de_l_adresse_repond_le_defi(client: TestClient) -> None:
    body = json.dumps({"challenge": "pogchamp-kappa-360noscope", "subscription": {}}).encode()
    response = client.post(
        "/api/twitch/eventsub",
        content=body,
        headers=signed_headers(body, "webhook_callback_verification"),
    )
    assert response.status_code == 200 and response.text == "pogchamp-kappa-360noscope"


@requires_postgres
def test_revocation_arrete_le_suivi(admin: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    created = tracked_creator(admin, monkeypatch)
    body = json.dumps(
        {"subscription": {"id": "sub-stream.online", "status": "authorization_revoked"}}
    ).encode()
    response = admin.post(
        "/api/twitch/eventsub", content=body, headers=signed_headers(body, "revocation")
    )
    assert response.status_code == 204
    assert admin.get(f"/api/admin/creators/{created['id']}").json()["twitch_tracking"] is False


@requires_postgres
def test_notification_non_signee_refusee(client: TestClient) -> None:
    body = json.dumps({"subscription": {"type": twitch.ONLINE}, "event": {}}).encode()
    headers = signed_headers(body, "notification", secret="pas-le-bon-secret")
    assert client.post("/api/twitch/eventsub", content=body, headers=headers).status_code == 403
    assert client.post("/api/twitch/eventsub", content=body).status_code == 403


@requires_postgres
def test_corps_illisible_signe_donne_400(client: TestClient) -> None:
    body = b"pas du json"
    response = client.post(
        "/api/twitch/eventsub", content=body, headers=signed_headers(body, "notification")
    )
    assert response.status_code == 400
