"""
Client Stripe minimal, par l'API REST avec `httpx` (aucun SDK, cahier des charges section 2.2).

- Corps `application/x-www-form-urlencoded` (paramètres imbriqués aplatis : `a[b][c]=…`).
- En-tête `Stripe-Version: $STRIPE_API_VERSION` sur CHAQUE appel ; `Stripe-Account: acct_…`
  pour agir sur le compte connecté d'un coach (paiement direct) ; `Idempotency-Key` pour les
  créations qu'un nouvel essai ne doit pas doubler (session de paiement, remboursement).
- La clé secrète ne sort jamais de ce module ni des journaux : un message d'erreur Stripe est
  repris tel quel (il ne contient pas la clé), jamais la requête.

Tests : `_transport` est remplacé par un `httpx.MockTransport` (aucun appel réseau réel).

Vérification des webhooks : `verify_signature` (HMAC SHA-256 de "{t}.{corps brut}", comparaison
à temps constant, tolérance de 5 minutes), cf. https://docs.stripe.com/webhooks#verify-manually.
"""

import hashlib
import hmac
import logging
import time
from collections.abc import Mapping, Sequence
from typing import Any
from urllib.parse import urlencode

import httpx

from app.core.config import settings

API_BASE = "https://api.stripe.com"
TIMEOUT_SECONDS = 20.0
SIGNATURE_TOLERANCE_SECONDS = 300

logger = logging.getLogger("uvicorn.error")

# Remplacé par un faux transport dans les tests (httpx.MockTransport).
_transport: httpx.BaseTransport | None = None


class StripeError(Exception):
    """Appel refusé par Stripe ou Stripe injoignable."""

    def __init__(
        self,
        message: str,
        *,
        status: int | None = None,
        code: str | None = None,
        kind: str | None = None,
    ) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.kind = kind


class StripeNotConfigured(StripeError):
    pass


def flatten(params: Mapping[str, Any], prefix: str = "") -> list[tuple[str, str]]:
    """
    Paramètres imbriqués au format attendu par Stripe : `{"a": {"b": 1}}` donne `a[b]=1`,
    une liste `{"x": ["u", "v"]}` donne `x[0]=u&x[1]=v`. None est omis, un booléen devient
    `true` / `false`.
    """
    pairs: list[tuple[str, str]] = []
    for key, value in params.items():
        name = f"{prefix}[{key}]" if prefix else str(key)
        pairs.extend(_flatten_value(name, value))
    return pairs


def _flatten_value(name: str, value: Any) -> list[tuple[str, str]]:
    if value is None:
        return []
    if isinstance(value, bool):
        return [(name, "true" if value else "false")]
    if isinstance(value, Mapping):
        return flatten(value, name)
    if isinstance(value, Sequence) and not isinstance(value, str):
        pairs: list[tuple[str, str]] = []
        for index, item in enumerate(value):
            pairs.extend(_flatten_value(f"{name}[{index}]", item))
        return pairs
    return [(name, str(value))]


def _headers(account: str | None, idempotency_key: str | None) -> dict[str, str]:
    headers = {
        "Authorization": f"Bearer {settings.stripe_secret_key}",
        "Stripe-Version": settings.stripe_api_version,
    }
    if account:
        headers["Stripe-Account"] = account
    if idempotency_key:
        headers["Idempotency-Key"] = idempotency_key
    return headers


def request(
    method: str,
    path: str,
    params: Mapping[str, Any] | None = None,
    *,
    account: str | None = None,
    idempotency_key: str | None = None,
) -> dict[str, Any]:
    """Appel à l'API Stripe ; renvoie l'objet JSON, lève `StripeError` sinon."""
    if not settings.stripe_configured:
        raise StripeNotConfigured("Stripe n'est pas configuré (STRIPE_SECRET_KEY).")
    pairs = flatten(params or {})
    headers = _headers(account, idempotency_key)
    try:
        with httpx.Client(
            base_url=API_BASE, timeout=TIMEOUT_SECONDS, transport=_transport
        ) as client:
            if method == "GET":
                response = client.get(path, params=pairs, headers=headers)
            else:
                headers["Content-Type"] = "application/x-www-form-urlencoded"
                response = client.request(method, path, content=urlencode(pairs), headers=headers)
    except httpx.HTTPError as error:
        raise StripeError(f"Stripe injoignable ({type(error).__name__})") from error
    try:
        body = response.json()
    except ValueError as error:
        raise StripeError(f"Réponse Stripe illisible (HTTP {response.status_code})") from error
    if not response.is_success:
        detail = body.get("error", {}) if isinstance(body, dict) else {}
        # Le message de Stripe ne contient jamais la clé ; la requête n'est pas journalisée.
        logger.warning(
            "Stripe a refusé %s %s (HTTP %s, %s) : %s",
            method,
            path,
            response.status_code,
            detail.get("code") or detail.get("type"),
            detail.get("message"),
        )
        raise StripeError(
            str(detail.get("message") or f"HTTP {response.status_code}"),
            status=response.status_code,
            code=detail.get("code"),
            kind=detail.get("type"),
        )
    if not isinstance(body, dict):
        raise StripeError("Réponse Stripe inattendue")
    return body


# --- Comptes connectés (section 5.2) -----------------------------------------------------


def account_params(coach_id: str, email: str | None) -> dict[str, Any]:
    """
    Paramètres de création du compte d'un coach. `controller[fees][payer]` ne peut être fixé
    qu'à la création : aucun compte n'est jamais créé sans ces paramètres.
    """
    return {
        "country": "FR",
        "email": email or None,
        "business_type": "individual",
        "capabilities": {
            "card_payments": {"requested": True},
            "transfers": {"requested": True},
        },
        "controller": {
            "fees": {"payer": "application"},
            "losses": {"payments": "application"},
            "requirement_collection": "stripe",
            "stripe_dashboard": {"type": "express"},
        },
        "settings": {"payouts": {"schedule": {"interval": "weekly", "weekly_anchor": "monday"}}},
        "metadata": {"coach_id": coach_id},
    }


def create_account(coach_id: str, email: str | None) -> dict[str, Any]:
    return request("POST", "/v1/accounts", account_params(coach_id, email))


def create_account_link(account: str, refresh_url: str, return_url: str) -> dict[str, Any]:
    return request(
        "POST",
        "/v1/account_links",
        {
            "account": account,
            "type": "account_onboarding",
            "refresh_url": refresh_url,
            "return_url": return_url,
        },
    )


def retrieve_account(account: str) -> dict[str, Any]:
    return request("GET", f"/v1/accounts/{account}")


def create_login_link(account: str) -> dict[str, Any]:
    return request("POST", f"/v1/accounts/{account}/login_links")


# --- Paiement (sections 5.4 à 5.7) -------------------------------------------------------


def create_checkout_session(
    params: Mapping[str, Any], *, account: str, idempotency_key: str
) -> dict[str, Any]:
    return request(
        "POST",
        "/v1/checkout/sessions",
        params,
        account=account,
        idempotency_key=idempotency_key,
    )


def retrieve_checkout_session(session_id: str, *, account: str) -> dict[str, Any]:
    """La session, avec le paiement et sa charge (identifiants de charge et de commission)."""
    return request(
        "GET",
        f"/v1/checkout/sessions/{session_id}",
        {"expand": ["payment_intent.latest_charge"]},
        account=account,
    )


def expire_checkout_session(session_id: str, *, account: str) -> dict[str, Any]:
    return request("POST", f"/v1/checkout/sessions/{session_id}/expire", account=account)


def create_refund(
    params: Mapping[str, Any], *, account: str, idempotency_key: str
) -> dict[str, Any]:
    return request("POST", "/v1/refunds", params, account=account, idempotency_key=idempotency_key)


def dashboard_url(account: str | None, payment_intent: str | None = None) -> str:
    """Lien vers le compte connecté (ou un paiement) dans le tableau de bord de la plateforme."""
    base = "https://dashboard.stripe.com" + ("/test" if settings.stripe_test_mode else "")
    if account and payment_intent:
        return f"{base}/connect/accounts/{account}/payments/{payment_intent}"
    if account:
        return f"{base}/connect/accounts/{account}"
    return base


# --- Webhook -----------------------------------------------------------------------------


def verify_signature(
    payload: bytes,
    header: str | None,
    secret: str,
    *,
    tolerance: int = SIGNATURE_TOLERANCE_SECONDS,
    now: float | None = None,
) -> bool:
    """Vrai si l'en-tête `Stripe-Signature` signe bien ce corps brut avec ce secret."""
    if not header or not secret:
        return False
    timestamp: int | None = None
    signatures: list[str] = []
    for part in header.split(","):
        key, _, value = part.strip().partition("=")
        if key == "t":
            try:
                timestamp = int(value)
            except ValueError:
                return False
        elif key == "v1":
            signatures.append(value)
    if timestamp is None or not signatures:
        return False
    current = time.time() if now is None else now
    if abs(current - timestamp) > tolerance:
        return False
    signed = f"{timestamp}.".encode() + payload
    expected = hmac.new(secret.encode(), signed, hashlib.sha256).hexdigest()
    return any(hmac.compare_digest(expected, candidate) for candidate in signatures)


def sign_payload(payload: bytes, secret: str, timestamp: int) -> str:
    """En-tête `Stripe-Signature` d'un corps (sert aux tests et à la Stripe CLI simulée)."""
    signed = f"{timestamp}.".encode() + payload
    digest = hmac.new(secret.encode(), signed, hashlib.sha256).hexdigest()
    return f"t={timestamp},v1={digest}"
