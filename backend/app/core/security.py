"""
Jetons signés (JWT HS256, clé `SECRET_KEY`) pour la session et l'état OAuth.

- Session : cookie HttpOnly `lc_session`, contient seulement l'identifiant du
  compte. Les droits (administrateur ou non) sont relus en base à chaque
  requête : retirer un droit prend effet immédiatement.
- État OAuth : cookie éphémère posé au départ vers Discord, relu au retour pour
  s'assurer que la réponse correspond bien à NOTRE demande (protection CSRF).
"""

import secrets
import time
from typing import Literal

from jose import JWTError, jwt

from app.core.config import settings

ALGORITHM = "HS256"
SESSION_COOKIE = "lc_session"
OAUTH_STATE_COOKIE = "lc_oauth_state"
OAUTH_STATE_MAX_AGE_SECONDS = 600

Intent = Literal["login", "signup"]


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


def create_oauth_state(intent: Intent, next_path: str | None) -> tuple[str, str]:
    """(nonce à envoyer à Discord, jeton à stocker dans le cookie)."""
    nonce = secrets.token_urlsafe(24)
    claims = {"typ": "oauth_state", "nonce": nonce, "intent": intent, "next": next_path}
    return nonce, _encode(claims, OAUTH_STATE_MAX_AGE_SECONDS)


def read_oauth_state(token: str, nonce: str) -> tuple[Intent, str | None] | None:
    """(intention, chemin de retour) si le jeton est valide ET correspond au nonce reçu."""
    claims = _decode(token, "oauth_state")
    if not claims:
        return None
    expected = claims.get("nonce")
    if not isinstance(expected, str) or not secrets.compare_digest(expected, nonce):
        return None
    intent = claims.get("intent")
    next_path = claims.get("next")
    if intent not in ("login", "signup"):
        return None
    return intent, safe_next_path(next_path if isinstance(next_path, str) else None)
