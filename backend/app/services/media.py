"""
Images envoyées depuis l'administration (couverture d'une actualité, par
exemple une affiche aux bonnes dimensions plutôt qu'un lien externe).

Stockage : disque local (`UPLOADS_DIR`), servi ensuite en statique par
FastAPI sous `/media` (cf. app/main.py). Choix cohérent avec l'hébergement
agnostique du provider visé pour le VPS (pas de dépendance à un service de
stockage tiers type S3).

Le nom d'origine du fichier n'est jamais réutilisé (seule l'extension en est
tirée) : ça évite toute traversée de chemin et les collisions de noms.

Limite volontaire : un ancien fichier n'est jamais supprimé (remplacement de
la couverture, suppression du post). Un fichier orphelin ne coûte que du
disque ; le supprimer risquerait de casser une référence encore utilisée
ailleurs (post dupliqué, lien partagé directement vers l'image, etc.).
"""

from pathlib import Path
from uuid import uuid4

from fastapi import UploadFile

UPLOADS_DIR = Path("uploads")
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)

MAX_UPLOAD_BYTES = 5 * 1024 * 1024  # 5 Mo
ALLOWED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".gif"}


class UploadRejected(Exception):
    """Fichier refusé : extension/type non autorisé, ou trop volumineux."""


class UploadTooLarge(UploadRejected):
    pass


async def save_upload(file: UploadFile) -> str:
    """Enregistre l'image envoyée et renvoie son adresse publique (`/media/…`)."""
    extension = Path(file.filename or "").suffix.lower()
    if extension not in ALLOWED_EXTENSIONS or not (file.content_type or "").startswith("image/"):
        raise UploadRejected(f"Format non autorisé : {extension or 'inconnu'}")

    content = await file.read()
    if len(content) > MAX_UPLOAD_BYTES:
        raise UploadTooLarge(
            f"Fichier trop volumineux (max {MAX_UPLOAD_BYTES // (1024 * 1024)} Mo)"
        )

    name = f"{uuid4().hex}{extension}"
    (UPLOADS_DIR / name).write_bytes(content)
    return f"/media/{name}"
