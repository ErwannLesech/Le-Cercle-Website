"""
Webhook Twitch EventSub : Twitch y notifie le début et la fin des lives des chaînes du
roster. Route publique, mais chaque message doit porter une signature valide (secret
partagé `TWITCH_EVENTSUB_SECRET`) : sans elle, ou sans configuration, tout est refusé.
"""

import json
from typing import Any

import psycopg
from fastapi import APIRouter, HTTPException, Request, Response, status
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import PlainTextResponse

from app.api.deps import Conn
from app.services import creators, twitch

router = APIRouter(prefix="/api/twitch", tags=["twitch"])


def _apply(conn: psycopg.Connection, message_type: str, payload: dict[str, Any]) -> None:
    subscription = payload.get("subscription", {})
    if message_type == "notification":
        event = payload.get("event", {})
        user_id = str(event.get("broadcaster_user_id", ""))
        if subscription.get("type") == twitch.ONLINE:
            # « live » seulement : Twitch signale aussi rediffusions et premières.
            if event.get("type", "live") == "live":
                creators.set_live_by_twitch_user(conn, user_id, True)
        elif subscription.get("type") == twitch.OFFLINE:
            creators.set_live_by_twitch_user(conn, user_id, False)
    elif message_type == "revocation" and subscription.get("id"):
        creators.forget_subscription(conn, str(subscription["id"]))


@router.post("/eventsub")
async def eventsub(request: Request, conn: Conn) -> Response:
    body = await request.body()
    headers = request.headers
    if not twitch.verify_signature(
        headers.get("twitch-eventsub-message-id", ""),
        headers.get("twitch-eventsub-message-timestamp", ""),
        body,
        headers.get("twitch-eventsub-message-signature", ""),
    ):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Signature invalide")
    try:
        payload = json.loads(body)
    except ValueError:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Corps illisible") from None

    message_type = headers.get("twitch-eventsub-message-type", "")
    if message_type == "webhook_callback_verification":
        # Twitch vérifie l'adresse à la création de l'abonnement : on répond le défi tel quel.
        return PlainTextResponse(str(payload.get("challenge", "")))
    await run_in_threadpool(_apply, conn, message_type, payload)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
