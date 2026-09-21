import pytest
from pydantic import ValidationError

from app.db.schema import TABLES
from app.models.partner import PARTNER_TIERS, PartnerIn


def test_fiche_minimale_valide_avec_valeurs_par_defaut() -> None:
    partner = PartnerIn(name="  Kairo  ")
    assert partner.name == "Kairo"
    assert (partner.tier, partner.sort_order, partner.is_visible) == ("supporter", 0, True)
    assert partner.url is None and partner.logo_url is None


def test_textes_vides_deviennent_none() -> None:
    partner = PartnerIn(
        name="Kairo", category="  ", category_en=" Gear ", description="", description_en=" x "
    )
    assert (partner.category, partner.category_en) == (None, "Gear")
    assert (partner.description, partner.description_en) == (None, "x")


def test_nom_obligatoire() -> None:
    with pytest.raises(ValidationError, match="nom"):
        PartnerIn(name="   ")


def test_niveau_inconnu_refuse() -> None:
    with pytest.raises(ValidationError):
        PartnerIn(name="Kairo", tier="gold")  # type: ignore[arg-type]


@pytest.mark.parametrize(
    "url", ["javascript:alert(1)", "data:text/html,<script>", "kairo.example", "https://"]
)
def test_lien_du_site_uniquement_http(url: str) -> None:
    with pytest.raises(ValidationError, match="http"):
        PartnerIn(name="Kairo", url=url)


def test_logo_importe_ou_lien_http_seulement() -> None:
    assert PartnerIn(name="K", logo_url="/media/" + "a" * 32 + ".png").logo_url is not None
    assert PartnerIn(name="K", logo_url="https://cdn.example/logo.svg").logo_url is not None
    with pytest.raises(ValidationError, match="http"):
        PartnerIn(name="K", logo_url="/media/../etc/passwd")
    with pytest.raises(ValidationError, match="http"):
        PartnerIn(name="K", logo_url="javascript:alert(1)")


@pytest.mark.parametrize("year", [1800, 2500])
def test_annee_de_debut_plausible(year: int) -> None:
    with pytest.raises(ValidationError):
        PartnerIn(name="Kairo", since_year=year)


def test_niveaux_du_modele_alignes_sur_la_base() -> None:
    check = dict(TABLES["partners"])["tier"]
    allowed = check.split("CHECK (tier IN (")[1].split("))")[0]
    assert allowed.replace("'", "").split(", ") == list(PARTNER_TIERS)
    assert f"DEFAULT '{PARTNER_TIERS[-1]}'" in check  # le défaut = le niveau le moins visible
