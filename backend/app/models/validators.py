"""Nettoyage et validation de saisie communs aux modèles d'administration."""

import re
from urllib.parse import urlparse

MEDIA_PATH = re.compile(r"/media/[0-9a-f]{32}\.\w+")
DOCUMENT_PATH = re.compile(r"/media/[0-9a-f]{32}\.pdf")


def clean(value: str | None) -> str | None:
    """Retire les espaces ; une chaîne vide devient None."""
    if value is None:
        return None
    value = value.strip()
    return value or None


def http_url(value: str | None) -> str | None:
    """Accepte uniquement http(s) : rejette `javascript:`, `data:`, etc."""
    value = clean(value)
    if value is None:
        return None
    parsed = urlparse(value)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError("doit être une adresse http(s) valide")
    return value


def document_url(value: str | None) -> str | None:
    """Un document (PDF) ne vient que d'un import (`/media/….pdf`, cf. services/media.py)."""
    value = clean(value)
    if value is None:
        return None
    if not DOCUMENT_PATH.fullmatch(value):
        raise ValueError("doit être un document PDF importé")
    return value


def image_url(value: str | None) -> str | None:
    """Une image peut aussi venir d'un import (`/media/…`, cf. services/media.py)."""
    value = clean(value)
    if value is None or MEDIA_PATH.fullmatch(value):
        return value
    return http_url(value)
