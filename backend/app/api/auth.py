"""
Connexion / création de compte avec Discord - un seul geste, quelle que soit
la situation de la personne (décision développeur du 2026-09-27, à valider
avec le client : avant, « se connecter » et « créer un compte » étaient deux
chemins choisis AVANT même de passer par Discord, alors que rien ne permet de
savoir si un compte existe déjà tant que Discord n'a pas répondu - une
personne sans compte qui cliquait « Se connecter » repartait de zéro après un
aller-retour Discord complet, juste pour recliquer sur l'autre onglet).

Déroulé :
1. `GET /api/auth/discord/login` → redirige vers Discord (un seul bouton, plus
   de distinction connexion/inscription à ce stade : elle est encore inconnue).
2. Discord renvoie sur `GET /api/auth/discord/callback` : le backend vérifie
   l'état (protection CSRF), lit le profil, puis :
   - un compte existe déjà pour ce Discord → connexion immédiate (cookie de
     session), redirection vers le site ;
   - sinon → LE COMPTE N'EST PAS ENCORE CRÉÉ. Le profil est mis de côté dans un
     cookie éphémère signé (`lc_pending_signup`, 10 min) et la personne est
     renvoyée vers `/connexion?pending=1` pour confirmer explicitement le
     consentement RGPD (elle voit déjà son pseudo Discord : l'aller-retour a
     déjà eu lieu, il ne reste que la confirmation).
3. `GET /api/auth/discord/pending` : ce que la page de confirmation affiche
   (pseudo, avatar) - jamais le jeton lui-même.
4. `GET /api/auth/discord/complete-signup` : la personne a coché la case et
   cliqué « Créer mon compte » → le compte est créé à partir du profil mis de
   côté, cookie de session posé, redirection vers le site.

Toute erreur redirige vers `/connexion?error=<code>`.
"""

import logging
from typing import Annotated, Any
from urllib.parse import urlencode

import psycopg
from fastapi import APIRouter, Query, Request, Response
from fastapi.responses import RedirectResponse

from app.api.deps import Conn, CurrentUser
from app.core.config import settings
from app.core.permissions import has_coaching_access, permissions_of
from app.core.security import (
    OAUTH_STATE_COOKIE,
    OAUTH_STATE_MAX_AGE_SECONDS,
    PENDING_SIGNUP_COOKIE,
    PENDING_SIGNUP_MAX_AGE_SECONDS,
    SESSION_COOKIE,
    create_oauth_state,
    create_pending_signup_token,
    create_session_token,
    read_oauth_state,
    read_pending_signup_token,
    safe_next_path,
)
from app.models.user import MeOut, PendingSignupOut, UserOut
from app.services import coaching, discord, teams, users

logger = logging.getLogger("uvicorn.error")

router = APIRouter(prefix="/api/auth", tags=["auth"])

AUTH_COOKIE_PATH = "/api/auth"


def _to_login_page(error: str) -> RedirectResponse:
    response = RedirectResponse(f"/connexion?{urlencode({'error': error})}", status_code=302)
    response.delete_cookie(OAUTH_STATE_COOKIE, path=AUTH_COOKIE_PATH)
    return response


def _session_response(target: str, user_id: str) -> RedirectResponse:
    response = RedirectResponse(target, status_code=302)
    response.delete_cookie(OAUTH_STATE_COOKIE, path=AUTH_COOKIE_PATH)
    response.delete_cookie(PENDING_SIGNUP_COOKIE, path=AUTH_COOKIE_PATH)
    response.set_cookie(
        SESSION_COOKIE,
        create_session_token(user_id),
        max_age=settings.session_max_age_seconds,
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite="lax",
        path="/",
    )
    return response


@router.get("/discord/login")
def discord_login(next: Annotated[str | None, Query()] = None) -> RedirectResponse:
    if not discord.is_configured():
        return _to_login_page("discord_unavailable")
    nonce, state_token = create_oauth_state(safe_next_path(next))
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


def _log_login(conn: psycopg.Connection, kind: str) -> None:
    """
    Trace anonyme de la fréquentation : « Connexion membre » (retour) ou « Inscription membre »
    (nouveau compte), avec le nombre total de comptes à cet instant. Aucun identifiant, pseudo ni
    adresse IP : la date vient de l'horodatage des logs (`docker compose logs -t backend`), ce qui
    suffit à compter les connexions par jour (cf. docs/journal-audit.md). Ne lève jamais.
    """
    try:
        row = conn.execute("SELECT count(*) AS n FROM users").fetchone()
        logger.info("%s membre | comptes membres : %s", kind, row["n"] if row else "?")
    except psycopg.Error:
        logger.info("%s membre", kind)


def _ensure_player(conn: psycopg.Connection, user: dict[str, Any]) -> None:
    """
    Chaque compte du site a sa fiche (son profil), reliée par `discord_id`. Une fiche déjà
    saisie par l'administration pour ce Discord (staff ou joueur pré-rempli) est simplement
    retrouvée, jamais doublée ; sinon une fiche discrète est créée (sans équipe, sans
    certification), que la personne complète ensuite depuis la page Compte.
    """
    teams.get_or_create_player_by_discord(
        conn, user["discord_id"], default_handle=user["display_name"]
    )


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
    ok, next_path = (
        read_oauth_state(state_cookie, state) if state_cookie and state else (False, None)
    )
    if not ok or not code:
        return _to_login_page("state_invalid")

    try:
        profile = discord.fetch_profile(code)
    except discord.DiscordError:
        return _to_login_page("discord_unavailable")

    existing = users.sign_in(
        conn,
        profile.discord_id,
        profile.display_name,
        profile.avatar_url,
        profile.banner_url,
        create=False,
    )
    if existing is not None:
        _ensure_player(conn, existing)
        _log_login(conn, "Connexion")
        default_target = "/admin" if permissions_of(existing) else "/"
        return _session_response(next_path or default_target, str(existing["id"]))

    # Aucun compte pour ce Discord : le profil est mis de côté le temps de la
    # confirmation RGPD (page suivante) - RIEN n'est créé avant ce geste explicite.
    pending_token = create_pending_signup_token(
        discord_id=profile.discord_id,
        display_name=profile.display_name,
        avatar_url=profile.avatar_url,
        banner_url=profile.banner_url,
        next_path=next_path,
    )
    response = RedirectResponse("/connexion?pending=1", status_code=302)
    response.delete_cookie(OAUTH_STATE_COOKIE, path=AUTH_COOKIE_PATH)
    response.set_cookie(
        PENDING_SIGNUP_COOKIE,
        pending_token,
        max_age=PENDING_SIGNUP_MAX_AGE_SECONDS,
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite="lax",
        path=AUTH_COOKIE_PATH,
    )
    return response


@router.get("/discord/pending", response_model=None)
def discord_pending(request: Request) -> PendingSignupOut | Response:
    """
    Ce que la page de confirmation affiche (pseudo, avatar) - jamais le jeton
    lui-même. 404 si rien n'est en attente ou que ça a expiré (10 min) : la page
    invite alors simplement à recommencer.
    """
    token = request.cookies.get(PENDING_SIGNUP_COOKIE)
    pending = read_pending_signup_token(token) if token else None
    if pending is None:
        return Response(status_code=404)
    return PendingSignupOut(display_name=pending["display_name"], avatar_url=pending["avatar_url"])


@router.get("/discord/complete-signup")
def complete_signup(request: Request, conn: Conn) -> RedirectResponse:
    """
    Atteindre cette adresse EST le consentement (la page de confirmation ne
    l'active qu'une fois la case cochée) - même niveau de garantie que l'ancien
    paramètre `terms=1`, simplement demandé une fois le profil déjà connu.
    """
    token = request.cookies.get(PENDING_SIGNUP_COOKIE)
    pending = read_pending_signup_token(token) if token else None
    if pending is None:
        return _to_login_page("state_invalid")
    user = users.sign_in(
        conn,
        pending["discord_id"],
        pending["display_name"],
        pending["avatar_url"],
        pending["banner_url"],
        create=True,
    )
    assert user is not None  # create=True : sign_in ne renvoie jamais None
    _ensure_player(conn, user)
    _log_login(conn, "Inscription")
    default_target = "/admin" if permissions_of(user) else "/"
    return _session_response(pending["next"] or default_target, str(user["id"]))


@router.get("/me")
def me(user: CurrentUser, conn: Conn) -> MeOut:
    if user is None:
        return MeOut(user=None)
    out = UserOut.from_row(user)
    out.coaching_access = has_coaching_access(user, public=settings.coaching_public)
    out.is_coach = coaching.get_by_user(conn, user["id"]) is not None
    return MeOut(user=out)


@router.get("/features")
def features(user: CurrentUser) -> dict[str, bool]:
    """Fonctionnalités visibles pour ce visiteur (connecté ou non) : menu et pied de page."""
    return {"coaching": has_coaching_access(user, public=settings.coaching_public)}


@router.post("/logout", status_code=204)
def logout() -> Response:
    response = Response(status_code=204)
    response.delete_cookie(SESSION_COOKIE, path="/")
    return response
