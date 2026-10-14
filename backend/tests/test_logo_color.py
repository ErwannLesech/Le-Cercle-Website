"""Couleur d'un logo : moyenne des couleurs au centre de l'image (accent des équipes externes)."""

from pathlib import Path

import pytest
from PIL import Image, ImageDraw

from app.services import media


def test_moyenne_du_centre_et_non_des_bords() -> None:
    # Bords rouges, centre bleu : seule la partie centrale compte.
    image = Image.new("RGB", (100, 100), (200, 0, 0))
    ImageDraw.Draw(image).rectangle((25, 25, 74, 74), fill=(0, 0, 200))
    assert media.center_color(image) == "#0000c8"


def test_fond_transparent_ignore() -> None:
    # Un disque vert sur fond transparent : la couleur n'est pas diluée par le fond.
    image = Image.new("RGBA", (100, 100), (0, 0, 0, 0))
    ImageDraw.Draw(image).ellipse((10, 10, 89, 89), fill=(20, 160, 60, 255))
    assert media.center_color(image) == "#14a03c"


@pytest.mark.parametrize("fill", [(255, 255, 255, 255), (0, 0, 0, 255), (128, 128, 128, 255)])
def test_logo_blanc_noir_ou_gris_sans_couleur(fill: tuple[int, int, int, int]) -> None:
    assert media.center_color(Image.new("RGBA", (50, 50), fill)) is None


def test_logo_entierement_transparent_sans_couleur() -> None:
    assert media.center_color(Image.new("RGBA", (50, 50), (255, 0, 0, 0))) is None


def test_logo_importe_lu_depuis_le_disque(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(media, "UPLOADS_DIR", tmp_path)
    media.logo_color.cache_clear()
    Image.new("RGB", (40, 40), (140, 31, 40)).save(
        tmp_path / "logo.webp", format="WEBP", lossless=True
    )
    assert media.logo_color("/media/logo.webp") == "#8c1f28"
    media.logo_color.cache_clear()


@pytest.mark.parametrize(
    "url", [None, "", "https://exemple.fr/logo.png", "/media/absent.webp", "/media/../secret.png"]
)
def test_adresse_inconnue_ou_externe_sans_couleur(
    url: str | None, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(media, "UPLOADS_DIR", tmp_path)
    media.logo_color.cache_clear()
    assert media.logo_color(url) is None
    media.logo_color.cache_clear()
