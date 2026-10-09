"""
Twitch : suivi du statut « En direct » des créateurs, par EventSub (webhooks).

Aucun polling : on s'abonne une fois par chaîne aux événements `stream.online` et
`stream.offline`, et Twitch appelle ensuite `POST /api/twitch/eventsub`
(cf. app/api/twitch.py). Aucune autorisation du créateur n'est nécessaire : l'identifiant
public de sa chaîne suffit (DAT §4.1.5). Ce module ne touche pas à la base ; l'écriture
de `creators.is_live` est dans `app/services/creators.py`.

Le suivi est actif seulement si `is_configured()` : identifiants de l'application Twitch,
secret des notifications et adresse publique en https. Mise en place pas à pas :
docs/createurs-twitch.md. Comme pour `discord_bot`, HTTP passe par httpx (déjà une
dépendance du projet), sans bibliothèque Twitch.
"""

import hashlib
import hmac
import logging
import re
import threading
import time
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx

from app.core.config import settings

logger = logging.getLogger("uvicorn.error")

TOKEN_URL = "https://id.twitch.tv/oauth2/token"
HELIX_URL = "https://api.twitch.tv/helix"
TIMEOUT_SECONDS = 10.0
ONLINE = "stream.online"
OFFLINE = "stream.offline"
# Twitch recommande de rejeter une notification datée de plus de 10 minutes (rejeu).
MAX_MESSAGE_AGE = timedelta(minutes=10)
# Valeur laissée par .env.example : elle ne compte pas comme un identifiant réel.
PLACEHOLDER = "changeme"


class TwitchError(Exception):
    """Twitch a refusé la demande, ou n'est pas joignable."""


def is_configured() -> bool:
    secrets = (
        settings.twitch_client_id,
        settings.twitch_client_secret,
        settings.twitch_eventsub_secret,
    )
    return all(s and s != PLACEHOLDER for s in secrets) and (
        settings.twitch_eventsub_callback_url.startswith("https://")
    )


# --- Jeton d'application (client credentials), gardé en mémoire jusqu'à expiration ---

_token_lock = threading.Lock()
_token: tuple[str, float] | None = None  # (jeton, échéance en secondes `time.monotonic`)


def _session() -> httpx.Client:
    return httpx.Client(timeout=TIMEOUT_SECONDS)


def _describe(response: httpx.Response) -> str:
    try:
        return f"HTTP {response.status_code} - {response.json().get('message')}"
    except (ValueError, AttributeError):
        return f"HTTP {response.status_code}"


def _app_token(client: httpx.Client, *, refresh: bool = False) -> str:
    global _token
    with _token_lock:
        if refresh or _token is None or _token[1] <= time.monotonic():
            response = client.post(
                TOKEN_URL,
                data={
                    "client_id": settings.twitch_client_id,
                    "client_secret": settings.twitch_client_secret,
                    "grant_type": "client_credentials",
                },
            )
            if not response.is_success:
                raise TwitchError(f"Jeton Twitch refusé ({_describe(response)})")
            body = response.json()
            # Marge d'une minute avant l'expiration réelle.
            _token = (body["access_token"], time.monotonic() + int(body["expires_in"]) - 60)
        return _token[0]


def _request(
    method: str,
    path: str,
    *,
    params: dict[str, str] | None = None,
    json: dict[str, Any] | None = None,
) -> httpx.Response:
    """Appel Helix authentifié ; un jeton refusé (401) est renouvelé une fois."""
    try:
        with _session() as client:
            for refresh in (False, True):
                headers = {
                    "Client-Id": settings.twitch_client_id,
                    "Authorization": f"Bearer {_app_token(client, refresh=refresh)}",
                }
                response = client.request(
                    method, f"{HELIX_URL}{path}", params=params, json=json, headers=headers
                )
                if response.status_code != httpx.codes.UNAUTHORIZED:
                    break
            return response
    except (httpx.HTTPError, ValueError, KeyError) as error:
        raise TwitchError("Twitch injoignable ou réponse inattendue") from error


def _data(response: httpx.Response) -> list[dict[str, Any]]:
    if not response.is_success:
        raise TwitchError(_describe(response))
    try:
        data = response.json()["data"]
    except (ValueError, KeyError) as error:
        raise TwitchError("Réponse Twitch inattendue") from error
    return data


# --- Chaînes ---


def find_user_id(login: str) -> str | None:
    """`broadcaster_user_id` de la chaîne, ou None si elle n'existe pas."""
    data = _data(_request("GET", "/users", params={"login": login}))
    return str(data[0]["id"]) if data else None


def is_live(user_id: str) -> bool:
    """État actuel de la chaîne (un seul appel, à l'abonnement : pas de polling)."""
    return bool(_data(_request("GET", "/streams", params={"user_id": user_id, "type": "live"})))


# --- Abonnements EventSub ---


def _existing_subscription(user_id: str, event_type: str) -> str:
    data = _data(
        _request("GET", "/eventsub/subscriptions", params={"type": event_type, "user_id": user_id})
    )
    for subscription in data:
        if subscription.get("condition", {}).get("broadcaster_user_id") == user_id:
            return str(subscription["id"])
    raise TwitchError("Abonnement Twitch déjà existant mais introuvable")


def subscribe(user_id: str, event_type: str) -> str:
    """Identifiant de l'abonnement (créé, ou déjà existant : la demande est idempotente)."""
    response = _request(
        "POST",
        "/eventsub/subscriptions",
        json={
            "type": event_type,
            "version": "1",
            "condition": {"broadcaster_user_id": user_id},
            "transport": {
                "method": "webhook",
                "callback": settings.twitch_eventsub_callback_url,
                "secret": settings.twitch_eventsub_secret,
            },
        },
    )
    if response.status_code == httpx.codes.CONFLICT:
        return _existing_subscription(user_id, event_type)
    try:
        return str(_data(response)[0]["id"])
    except IndexError as error:
        raise TwitchError("Réponse Twitch inattendue") from error


def unsubscribe(subscription_id: str) -> None:
    response = _request("DELETE", "/eventsub/subscriptions", params={"id": subscription_id})
    if not response.is_success and response.status_code != httpx.codes.NOT_FOUND:
        raise TwitchError(_describe(response))


def subscribe_stream_events(user_id: str) -> tuple[str, str]:
    """Abonne la chaîne au début ET à la fin de live ; renvoie (id online, id offline)."""
    online = subscribe(user_id, ONLINE)
    try:
        return online, subscribe(user_id, OFFLINE)
    except TwitchError:
        try:
            unsubscribe(online)  # pas d'abonnement à moitié en place
        except TwitchError:
            logger.warning("Twitch : abonnement %s non annulé après un échec", online)
        raise


# --- Notifications reçues (webhook) ---


def _parse_timestamp(value: str) -> datetime:
    # Twitch envoie des nanosecondes (« …12.634234626Z »), au-delà de ce que Python lit.
    return datetime.fromisoformat(re.sub(r"(\.\d{6})\d+", r"\1", value))


def verify_signature(message_id: str, timestamp: str, body: bytes, signature: str) -> bool:
    """
    Vrai si la notification vient bien de Twitch : HMAC-SHA256 de
    `id + horodatage + corps brut` avec le secret partagé, et message récent.
    """
    secret = settings.twitch_eventsub_secret
    if not (secret and message_id and timestamp and signature):
        return False
    expected = hmac.new(
        secret.encode(), message_id.encode() + timestamp.encode() + body, hashlib.sha256
    ).hexdigest()
    if not hmac.compare_digest(f"sha256={expected}", signature):
        return False
    try:
        age = datetime.now(UTC) - _parse_timestamp(timestamp)
    except (ValueError, TypeError):  # horodatage illisible, ou sans fuseau
        return False
    return abs(age) <= MAX_MESSAGE_AGE
