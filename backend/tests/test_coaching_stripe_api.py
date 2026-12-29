"""Client Stripe REST (faux transport httpx, aucun appel réseau) et signature des webhooks."""

from datetime import UTC, datetime
from urllib.parse import parse_qsl
from uuid import uuid4

import httpx
import pytest

from app.core.config import settings
from app.services import coaching_stripe_api as stripe
from app.services.coaching_bookings import checkout_params


@pytest.fixture
def captured(monkeypatch: pytest.MonkeyPatch) -> list[httpx.Request]:
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        if request.url.path == "/v1/refunds" and b"amount=999999" in request.content:
            return httpx.Response(
                400,
                json={
                    "error": {
                        "message": "Montant trop élevé",
                        "code": "amount_too_large",
                        "type": "invalid_request_error",
                    }
                },
            )
        return httpx.Response(200, json={"id": "obj_1", "url": "https://stripe.test/x"})

    monkeypatch.setattr(settings, "stripe_secret_key", "sk_test_cle")
    monkeypatch.setattr(settings, "stripe_api_version", "2025-09-30.clover")
    monkeypatch.setattr(stripe, "_transport", httpx.MockTransport(handler))
    return requests


def form(request: httpx.Request) -> dict[str, str]:
    return dict(parse_qsl(request.content.decode()))


def test_parametres_imbriques_aplatis() -> None:
    assert stripe.flatten({"a": {"b": {"c": 1}}, "l": ["x", {"y": True}], "n": None}) == [
        ("a[b][c]", "1"),
        ("l[0]", "x"),
        ("l[1][y]", "true"),
    ]


def test_creation_du_compte_avec_les_proprietes_controller(captured: list[httpx.Request]) -> None:
    stripe.create_account("coach-1", "coach@example.com")
    [request] = captured
    assert request.method == "POST" and request.url.path == "/v1/accounts"
    assert request.headers["Stripe-Version"] == "2025-09-30.clover"
    assert request.headers["Authorization"] == "Bearer sk_test_cle"
    assert request.headers["Content-Type"] == "application/x-www-form-urlencoded"
    assert "Stripe-Account" not in request.headers
    assert form(request) == {
        "country": "FR",
        "email": "coach@example.com",
        "business_type": "individual",
        "capabilities[card_payments][requested]": "true",
        "capabilities[transfers][requested]": "true",
        "controller[fees][payer]": "application",
        "controller[losses][payments]": "application",
        "controller[requirement_collection]": "stripe",
        "controller[stripe_dashboard][type]": "express",
        "settings[payouts][schedule][interval]": "weekly",
        "settings[payouts][schedule][weekly_anchor]": "monday",
        "metadata[coach_id]": "coach-1",
    }
    # Jamais de `type=express` : ce sont les propriétés `controller` qui font payer les frais à
    # la plateforme.
    assert "type" not in form(request)


def test_compte_sans_email(captured: list[httpx.Request]) -> None:
    stripe.create_account("coach-1", None)
    assert "email" not in form(captured[0])


def test_lien_d_inscription_et_tableau_de_bord(captured: list[httpx.Request]) -> None:
    stripe.create_account_link("acct_1", "https://site/r", "https://site/ok")
    stripe.create_login_link("acct_1")
    link, login = captured
    assert form(link) == {
        "account": "acct_1",
        "type": "account_onboarding",
        "refresh_url": "https://site/r",
        "return_url": "https://site/ok",
    }
    assert login.url.path == "/v1/accounts/acct_1/login_links"


def test_session_sur_le_compte_du_coach_avec_idempotence(captured: list[httpx.Request]) -> None:
    booking_id = uuid4()
    now = datetime(2026, 11, 10, 12, 0, tzinfo=UTC)
    params = checkout_params(
        {
            "id": booking_id,
            "starts_at": datetime(2026, 11, 20, 17, 0, tzinfo=UTC),
            "price_cents": 2500,
            "commission_cents": 250,
        },
        {"title": "Analyse de replay"},
        {"display_name": "Kairo", "timezone": "Europe/Paris"},
        success_url="https://site/coaching/reservation/x?session_id={CHECKOUT_SESSION_ID}",
        cancel_url="https://site/coaching/kairo?annule=x",
        now=now,
    )
    stripe.create_checkout_session(
        params, account="acct_coach", idempotency_key=f"booking-{booking_id}-checkout-1"
    )
    [request] = captured
    assert request.headers["Stripe-Account"] == "acct_coach"
    assert request.headers["Idempotency-Key"] == f"booking-{booking_id}-checkout-1"
    body = form(request)
    assert body["mode"] == "payment"
    assert body["line_items[0][quantity]"] == "1"
    assert body["line_items[0][price_data][currency]"] == "eur"
    assert body["line_items[0][price_data][unit_amount]"] == "2500"
    assert (
        body["line_items[0][price_data][product_data][name]"]
        == "Analyse de replay - Kairo - 20/11/2026 18:00"
    )
    assert body["payment_intent_data[application_fee_amount]"] == "250"
    assert body["payment_intent_data[metadata][booking_id]"] == str(booking_id)
    assert body["metadata[booking_id]"] == str(booking_id)
    assert body["client_reference_id"] == str(booking_id)
    assert body["locale"] == "auto"
    assert body["success_url"].endswith("session_id={CHECKOUT_SESSION_ID}")
    expires = int(body["expires_at"]) - int(now.timestamp())
    assert 30 * 60 <= expires <= 32 * 60
    assert "payment_method_types[0]" not in body  # moyens de paiement du tableau de bord


def test_erreur_stripe_lisible(captured: list[httpx.Request]) -> None:
    with pytest.raises(stripe.StripeError) as error:
        stripe.create_refund(
            {"payment_intent": "pi_1", "amount": 999999},
            account="acct_1",
            idempotency_key="refund-1",
        )
    assert error.value.status == 400 and error.value.code == "amount_too_large"
    assert "sk_test" not in str(error.value)


def test_stripe_non_configure(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "stripe_secret_key", "")
    with pytest.raises(stripe.StripeNotConfigured):
        stripe.retrieve_account("acct_1")


def test_lecture_de_session_developpee(captured: list[httpx.Request]) -> None:
    stripe.retrieve_checkout_session("cs_1", account="acct_1")
    [request] = captured
    assert request.method == "GET" and request.url.path == "/v1/checkout/sessions/cs_1"
    assert request.url.params["expand[0]"] == "payment_intent.latest_charge"
    assert request.headers["Stripe-Account"] == "acct_1"


# --- Signature ------------------------------------------------------------------------------

SECRET = "whsec_test"


def test_signature_valide() -> None:
    payload = b'{"id": "evt_1"}'
    header = stripe.sign_payload(payload, SECRET, 1_700_000_000)
    assert stripe.verify_signature(payload, header, SECRET, now=1_700_000_100)


def test_signature_rejetee_si_corps_modifie_secret_faux_ou_trop_vieille() -> None:
    payload = b'{"id": "evt_1"}'
    header = stripe.sign_payload(payload, SECRET, 1_700_000_000)
    assert not stripe.verify_signature(b'{"id": "evt_2"}', header, SECRET, now=1_700_000_000)
    assert not stripe.verify_signature(payload, header, "whsec_autre", now=1_700_000_000)
    assert not stripe.verify_signature(payload, header, SECRET, now=1_700_000_000 + 301)
    assert not stripe.verify_signature(payload, None, SECRET)
    assert not stripe.verify_signature(payload, "t=abc,v1=00", SECRET)
    assert not stripe.verify_signature(payload, header, "", now=1_700_000_000)


def test_plusieurs_signatures_v1_acceptees() -> None:
    payload = b"{}"
    good = stripe.sign_payload(payload, SECRET, 1_700_000_000).split(",")[1]
    header = f"t=1700000000,v1=deadbeef,{good}"
    assert stripe.verify_signature(payload, header, SECRET, now=1_700_000_000)
