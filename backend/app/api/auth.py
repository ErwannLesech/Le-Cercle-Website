"""
Connexion / création de compte avec Discord.

Déroulé :
1. `GET /api/auth/discord/login?intent=login|signup` → redirige vers Discord.
   `signup` exige `terms=1` (consentement explicite, RGPD) et crée le compte ;
   `login` refuse les personnes sans compte.
2. Discord renvoie sur `GET /api/auth/discord/callback` : le backend vérifie
   l'état, lit le profil, ouvre la session (cookie HttpOnly) puis redirige vers
   le site. Toute erreur redirige vers `/connexion?error=<code>`.
"""

from typing import Annotated
from urllib.parse import urlencode

from fastapi import APIRouter, Query, Request, Response
from fastapi.responses import RedirectResponse

from app.api.deps import Conn, CurrentUser
from app.core.config import settings
from app.core.security import (
    OAUTH_STATE_COOKIE,
    OAUTH_STATE_MAX_AGE_SECONDS,
    SESSION_COOKIE,
    Intent,
    create_oauth_state,
    create_session_token,
    read_oauth_state,
    safe_next_path,
)
from app.models.user import MeOut, UserOut
from app.services import discord, users

router = APIRouter(prefix="/api/auth", tags=["auth"])

AUTH_COOKIE_PATH = "/api/auth"


def _to_login_page(error: str) -> RedirectResponse:
    response = RedirectResponse(f"/connexion?{urlencode({'error': error})}", status_code=302)
    response.delete_cookie(OAUTH_STATE_COOKIE, path=AUTH_COOKIE_PATH)
    return response


@router.get("/discord/login")
def discord_login(
    intent: Annotated[Intent, Query()] = "login",
    terms: Annotated[bool, Query()] = False,
    next: Annotated[str | None, Query()] = None,
) -> RedirectResponse:
    if intent == "signup" and not terms:
        return _to_login_page("terms_required")
    if not discord.is_configured():
        return _to_login_page("discord_unavailable")
    nonce, state_token = create_oauth_state(intent, safe_next_path(next))
    response = RedirectResponse(discord.build_authorize_url(nonce), status_code=302)
    response.set_cookie(
        OAUTH_STATE_COOKIE,
        state_token,
        max_age=OAUTH_STATE_MAX_AGE_SECONDS,
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite="lax",  # le retour depuis Discord est une navigation de premier niveau
        path=AUTH_COOKIE_PATH,
    )
    return response


@router.get("/discord/callback")
def discord_callback(
    request: Request,
    conn: Conn,
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
) -> RedirectResponse:
    if error:  # la personne a refusé l'autorisation chez Discord
        return _to_login_page("discord_denied")
    state_cookie = request.cookies.get(OAUTH_STATE_COOKIE)
    parsed = read_oauth_state(state_cookie, state) if state_cookie and state else None
    if parsed is None or not code:
        return _to_login_page("state_invalid")
    intent, next_path = parsed

    try:
        profile = discord.fetch_profile(code)
    except discord.DiscordError:
        return _to_login_page("discord_unavailable")

    user = users.sign_in(
        conn,
        profile.discord_id,
        profile.display_name,
        profile.avatar_url,
        profile.banner_url,
        create=intent == "signup",
    )
    if user is None:
        return _to_login_page("no_account")
    # Garde-fou is_approved désactivé : aucune fonctionnalité du Lot 1 n'est
    # aujourd'hui réservée aux membres approuvés (seul is_admin protège
    # l'administration). La colonne reste en base, prête à être réactivée le
    # jour où une validation manuelle ou une liste blanche aura un usage réel.

    default_target = "/admin" if user["is_admin"] else "/"
    response = RedirectResponse(next_path or default_target, status_code=302)
    response.delete_cookie(OAUTH_STATE_COOKIE, path=AUTH_COOKIE_PATH)
    response.set_cookie(
        SESSION_COOKIE,
        create_session_token(str(user["id"])),
        max_age=settings.session_max_age_seconds,
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite="lax",
        path="/",
    )
    return response


@router.get("/me")
def me(user: CurrentUser) -> MeOut:
    return MeOut(user=UserOut.from_row(user) if user else None)


@router.post("/logout", status_code=204)
def logout() -> Response:
    response = Response(status_code=204)
    response.delete_cookie(SESSION_COOKIE, path="/")
    return response
