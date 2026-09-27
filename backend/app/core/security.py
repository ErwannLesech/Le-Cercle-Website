"""
Jetons signés (JWT HS256, clé `SECRET_KEY`) pour la session, l'état OAuth et
l'inscription en attente.

- Session : cookie HttpOnly `lc_session`, contient seulement l'identifiant du
  compte. Les droits (administrateur ou non) sont relus en base à chaque
  requête : retirer un droit prend effet immédiatement.
- État OAuth : cookie éphémère posé au départ vers Discord, relu au retour pour
  s'assurer que la réponse correspond bien à NOTRE demande (protection CSRF).
- Inscription en attente : décision développeur du 2026-09-27 (à valider avec
  le client) — connexion et inscription ne sont plus deux chemins choisis par
  la personne AVANT de passer par Discord (elle ne sait pas encore si un
  compte existe), mais UNE seule action ; le backend découvre après coup, au
  retour de Discord, s'il faut créer le compte. S'il le faut, le profil Discord
  est mis de côté dans ce jeton (cookie éphémère) le temps que la personne
  confirme son consentement (RGPD) sur une seconde page — jamais de compte créé
  sans ce passage explicite.
"""

import secrets
import time

from jose import JWTError, jwt

from app.core.config import settings

ALGORITHM = "HS256"
SESSION_COOKIE = "lc_session"
OAUTH_STATE_COOKIE = "lc_oauth_state"
OAUTH_STATE_MAX_AGE_SECONDS = 600
PENDING_SIGNUP_COOKIE = "lc_pending_signup"
PENDING_SIGNUP_MAX_AGE_SECONDS = 600


def _encode(claims: dict[str, object], max_age_seconds: int) -> str:
    payload = {**claims, "exp": int(time.time()) + max_age_seconds}
    return jwt.encode(payload, settings.secret_key, algorithm=ALGORITHM)


def _decode(token: str, kind: str) -> dict[str, object] | None:
    try:
        claims = jwt.decode(token, settings.secret_key, algorithms=[ALGORITHM])
    except JWTError:
        return None
    return claims if claims.get("typ") == kind else None


def create_session_token(user_id: str) -> str:
    return _encode({"typ": "session", "sub": user_id}, settings.session_max_age_seconds)


def read_session_token(token: str) -> str | None:
    """Identifiant du compte, ou None si le jeton est invalide ou expiré."""
    claims = _decode(token, "session")
    subject = claims.get("sub") if claims else None
    return subject if isinstance(subject, str) else None


def safe_next_path(value: str | None) -> str | None:
    """Chemin interne pour la redirection après connexion (jamais une URL externe)."""
    if not value or not value.startswith("/") or value.startswith("//") or "\\" in value:
        return None
    return value


def create_oauth_state(next_path: str | None) -> tuple[str, str]:
    """(nonce à envoyer à Discord, jeton à stocker dans le cookie)."""
    nonce = secrets.token_urlsafe(24)
    claims = {"typ": "oauth_state", "nonce": nonce, "next": next_path}
    return nonce, _encode(claims, OAUTH_STATE_MAX_AGE_SECONDS)


def read_oauth_state(token: str, nonce: str) -> tuple[bool, str | None]:
    """(le jeton correspond bien au nonce reçu, chemin de retour éventuel)."""
    claims = _decode(token, "oauth_state")
    if not claims:
        return False, None
    expected = claims.get("nonce")
    if not isinstance(expected, str) or not secrets.compare_digest(expected, nonce):
        return False, None
    next_path = claims.get("next")
    return True, safe_next_path(next_path if isinstance(next_path, str) else None)


def create_pending_signup_token(
    *,
    discord_id: str,
    display_name: str,
    avatar_url: str | None,
    banner_url: str | None,
    next_path: str | None,
) -> str:
    """Profil Discord mis de côté le temps du consentement (cf. docstring du module)."""
    claims = {
        "typ": "pending_signup",
        "discord_id": discord_id,
        "display_name": display_name,
        "avatar_url": avatar_url,
        "banner_url": banner_url,
        "next": next_path,
    }
    return _encode(claims, PENDING_SIGNUP_MAX_AGE_SECONDS)


def read_pending_signup_token(token: str) -> dict[str, str | None] | None:
    """Le profil Discord mis de côté, ou None si le jeton est invalide, absent ou expiré."""
    claims = _decode(token, "pending_signup")
    if not claims:
        return None
    discord_id, display_name = claims.get("discord_id"), claims.get("display_name")
    if not isinstance(discord_id, str) or not isinstance(display_name, str):
        return None
    next_path = claims.get("next")
    avatar_url, banner_url = claims.get("avatar_url"), claims.get("banner_url")
    return {
        "discord_id": discord_id,
        "display_name": display_name,
        "avatar_url": avatar_url if isinstance(avatar_url, str) else None,
        "banner_url": banner_url if isinstance(banner_url, str) else None,
        "next": safe_next_path(next_path if isinstance(next_path, str) else None),
    }
