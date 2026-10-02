"""Traitement des images importées (Pillow) : réduction, déclinaisons, transparence, GIF. Sans base de données."""

from io import BytesIO

import pytest
from PIL import Image

from app.services import media


def _image_bytes(size: tuple[int, int]) -> bytes:
    out = BytesIO()
    Image.new("RGB", size, (200, 30, 30)).save(out, format="PNG")
    return out.getvalue()


def test_grande_image_reduite_et_declinaisons_sans_agrandissement() -> None:
    processed = media.process_image(_image_bytes((4000, 2000)))
    assert Image.open(BytesIO(processed.content)).size == (media.MAX_SIDE, media.MAX_SIDE // 2)
    assert Image.open(BytesIO(processed.variants[480])).size == (480, 240)
    assert Image.open(BytesIO(processed.variants[1600])).size == (1600, 800)


def test_petite_image_jamais_agrandie() -> None:
    processed = media.process_image(_image_bytes((300, 200)))
    assert Image.open(BytesIO(processed.content)).size == (300, 200)
    assert all(data == processed.content for data in processed.variants.values())


def test_png_transparent_garde_sa_transparence() -> None:
    out = BytesIO()
    Image.new("RGBA", (64, 64), (0, 0, 0, 0)).save(out, format="PNG")
    processed = media.process_image(out.getvalue())
    assert Image.open(BytesIO(processed.content)).convert("RGBA").getpixel((0, 0))[3] == 0


def test_gif_anime_conserve_tel_quel() -> None:
    out = BytesIO()
    frames = [Image.new("RGB", (16, 16), color) for color in ((255, 0, 0), (0, 0, 255))]
    frames[0].save(out, format="GIF", save_all=True, append_images=frames[1:], duration=100, loop=0)
    processed = media.process_image(out.getvalue())
    assert processed.extension == ".gif" and processed.content == out.getvalue()
    assert processed.variants == {}


def test_faux_fichier_image_refuse() -> None:
    with pytest.raises(media.UploadRejected):
        media.process_image(b"ceci n'est pas une image")
