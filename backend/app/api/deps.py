"""Dépendances communes des routes : compte connecté et droits d'administration."""

from typing import Annotated, Any

import psycopg
from fastapi import Depends, HTTPException, Request, status

from app.core.security import SESSION_COOKIE, read_session_token
from app.db.session import get_conn
from app.services import users

Conn = Annotated[psycopg.Connection, Depends(get_conn)]


def current_user(request: Request, conn: Conn) -> dict[str, Any] | None:
    """Compte de la session, ou None (visiteur ou session expirée).

    is_approved n'est plus vérifié ici (cf. app/api/auth.py) : aucune
    fonctionnalité du Lot 1 n'est aujourd'hui réservée aux membres approuvés.
    """
    token = request.cookies.get(SESSION_COOKIE)
    user_id = read_session_token(token) if token else None
    if user_id is None:
        return None
    try:
        user = users.get_by_id(conn, user_id)
    except psycopg.errors.InvalidTextRepresentation:  # identifiant qui n'est pas un UUID
        return None
    return user


CurrentUser = Annotated[dict[str, Any] | None, Depends(current_user)]


def require_admin(user: CurrentUser) -> dict[str, Any]:
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Connexion requise")
    if not user["is_admin"]:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Réservé aux administrateurs")
    return user


AdminUser = Annotated[dict[str, Any], Depends(require_admin)]
