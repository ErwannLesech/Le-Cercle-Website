"""
Images envoyées depuis l'administration (couverture d'une actualité, par
exemple une affiche aux bonnes dimensions plutôt qu'un lien externe).

Stockage : disque local (`UPLOADS_DIR`), servi ensuite en statique par
FastAPI sous `/media` (cf. app/main.py). Choix cohérent avec l'hébergement
agnostique du provider visé pour le VPS (pas de dépendance à un service de
stockage tiers type S3).

Le nom d'origine du fichier n'est jamais réutilisé (seule l'extension en est
tirée) : ça évite toute traversée de chemin et les collisions de noms.

Traitement à l'import (décision développeur du 2026-10-02, à valider avec le
client ; Pillow ajouté sur demande d'Erwann) : l'image est vraiment décodée
(un faux fichier est refusé), remise dans le bon sens (EXIF), ramenée à
MAX_SIDE px au plus sur son grand côté (jamais agrandie), puis réencodée en
WebP sans métadonnées (donc sans position GPS). Trois déclinaisons plus
petites (`<id>-480.webp`, `-960`, `-1600`) servent au `srcset` du frontend
(`lib/mediaSrcSet.ts`) : un mobile ne télécharge pas l'image de 2400 px. Seul
un GIF animé est conservé tel quel (le réencoder en ferait une image fixe).

Limite volontaire : un ancien fichier n'est jamais supprimé (remplacement de
la couverture, suppression du post). Un fichier orphelin ne coûte que du
disque ; le supprimer risquerait de casser une référence encore utilisée
ailleurs (post dupliqué, lien partagé directement vers l'image, etc.).
"""

import asyncio
from dataclasses import dataclass
from io import BytesIO
from pathlib import Path
from uuid import uuid4

from fastapi import UploadFile
from PIL import Image, ImageOps, UnidentifiedImageError

UPLOADS_DIR = Path("uploads")
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)

MAX_UPLOAD_BYTES = 5 * 1024 * 1024  # 5 Mo
ALLOWED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".gif"}
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP", "GIF"}

# Grand côté maximal de l'image conservée (le bandeau d'équipe conseillé fait 2400 px de large).
MAX_SIDE = 2400
# Largeurs des déclinaisons du `srcset` : à garder identiques à `lib/mediaSrcSet.ts` (frontend).
VARIANT_WIDTHS = (480, 960, 1600)
WEBP_QUALITY = 82
# Protection contre les « bombes de décompression » : un petit fichier qui se décode en image gigantesque.
MAX_PIXELS = 40_000_000


class UploadRejected(Exception):
    """Fichier refusé : extension/type non autorisé, image illisible ou trop volumineux."""


class UploadTooLarge(UploadRejected):
    pass


@dataclass(frozen=True)
class ProcessedImage:
    """Fichiers à écrire : extension du fichier principal, ses octets, puis les déclinaisons."""

    extension: str
    content: bytes
    variants: dict[int, bytes]  # largeur -> octets


def _encode(image: Image.Image) -> bytes:
    out = BytesIO()
    image.save(out, format="WEBP", quality=WEBP_QUALITY, method=4)
    return out.getvalue()


def process_image(content: bytes) -> ProcessedImage:
    """Valide, redresse, réduit et réencode l'image (voir l'en-tête du module)."""
    try:
        image = Image.open(BytesIO(content))
        if image.format not in ALLOWED_FORMATS:
            raise UploadRejected(f"Format non autorisé : {image.format or 'inconnu'}")
        if image.width * image.height > MAX_PIXELS:
            raise UploadRejected("Image trop grande (dimensions en pixels).")
        animated = getattr(image, "n_frames", 1) > 1
        image.load()
    except UploadRejected:
        raise
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError) as error:
        raise UploadRejected("Fichier illisible : ce n'est pas une image valide.") from error

    if image.format == "GIF" and animated:
        return ProcessedImage(".gif", content, {})

    image = ImageOps.exif_transpose(image)
    image = image.convert("RGBA" if image.has_transparency_data else "RGB")
    # `thumbnail` ne fait que réduire : une petite image n'est jamais agrandie.
    image.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)
    main = _encode(image)

    variants: dict[int, bytes] = {}
    for width in VARIANT_WIDTHS:
        if image.width > width:
            height = max(1, round(image.height * width / image.width))
            variants[width] = _encode(image.resize((width, height), Image.Resampling.LANCZOS))
        else:
            variants[width] = main  # déjà plus petite : le même fichier, pour que chaque nom existe
    return ProcessedImage(".webp", main, variants)


# Documents (règlement d'une compétition) : un PDF servi tel quel sous `/media`, sans traitement.
MAX_DOCUMENT_BYTES = 10 * 1024 * 1024  # 10 Mo
PDF_SIGNATURE = b"%PDF-"


async def save_document(file: UploadFile) -> str:
    """Enregistre un PDF et renvoie son adresse publique (`/media/<id>.pdf`). Le fichier doit
    porter l'extension .pdf ET commencer par la signature PDF : un autre fichier renommé est refusé."""
    if Path(file.filename or "").suffix.lower() != ".pdf":
        raise UploadRejected("Format non autorisé : seul un PDF est accepté.")
    content = await file.read()
    if len(content) > MAX_DOCUMENT_BYTES:
        raise UploadTooLarge(
            f"Fichier trop volumineux (max {MAX_DOCUMENT_BYTES // (1024 * 1024)} Mo)"
        )
    if not content.startswith(PDF_SIGNATURE):
        raise UploadRejected("Fichier illisible : ce n'est pas un PDF valide.")
    name = f"{uuid4().hex}.pdf"
    (UPLOADS_DIR / name).write_bytes(content)
    return f"/media/{name}"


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

    processed = await asyncio.to_thread(process_image, content)
    stem = uuid4().hex
    (UPLOADS_DIR / f"{stem}{processed.extension}").write_bytes(processed.content)
    for width, data in processed.variants.items():
        (UPLOADS_DIR / f"{stem}-{width}{processed.extension}").write_bytes(data)
    return f"/media/{stem}{processed.extension}"
