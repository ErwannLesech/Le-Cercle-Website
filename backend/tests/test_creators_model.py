import pytest
from pydantic import ValidationError

from app.models.creator import SOCIAL_NETWORKS, CreatorIn, twitch_login


def test_fiche_minimale_valide_avec_valeurs_par_defaut() -> None:
    creator = CreatorIn(handle="  Mayu  ", twitch_login="Mayu_LoL")
    assert (creator.handle, creator.twitch_login) == ("Mayu", "mayu_lol")
    assert (creator.sort_order, creator.is_visible, creator.socials) == (0, True, {})
    assert creator.avatar_url is None and creator.role is None


@pytest.mark.parametrize(
    "saisie",
    [
        "Mayu_LoL",
        "@mayu_lol",
        "twitch.tv/mayu_lol",
        "https://www.twitch.tv/Mayu_LoL",
        "https://m.twitch.tv/mayu_lol/",
    ],
)
def test_chaine_twitch_acceptee_sous_toutes_ses_formes(saisie: str) -> None:
    assert twitch_login(saisie) == "mayu_lol"


@pytest.mark.parametrize(
    "saisie",
    ["", "ab", "a" * 26, "mayu lol", "mayu-lol", "https://youtube.com/@mayu", "twitch.tv/"],
)
def test_chaine_twitch_invalide_refusee(saisie: str) -> None:
    with pytest.raises(ValidationError, match="Twitch"):
        CreatorIn(handle="Mayu", twitch_login=saisie)


def test_pseudo_obligatoire() -> None:
    with pytest.raises(ValidationError, match="pseudo"):
        CreatorIn(handle="   ", twitch_login="mayu_lol")


def test_textes_vides_deviennent_none() -> None:
    creator = CreatorIn(
        handle="Mayu",
        twitch_login="mayu_lol",
        game="  ",
        role=" Streamer ",
        role_en="",
        description="",
        description_en=" x ",
    )
    assert (creator.game, creator.role, creator.role_en) == (None, "Streamer", None)
    assert (creator.description, creator.description_en) == (None, "x")


def test_reseaux_vides_ignores_et_ordonnes() -> None:
    creator = CreatorIn(
        handle="Mayu",
        twitch_login="mayu_lol",
        socials={
            "x": "https://x.com/mayu",
            "youtube": " https://youtube.com/@mayu ",
            "tiktok": "  ",
        },
    )
    assert creator.socials == {"youtube": "https://youtube.com/@mayu", "x": "https://x.com/mayu"}
    assert list(creator.socials) == [n for n in SOCIAL_NETWORKS if n in creator.socials]


def test_reseau_inconnu_refuse() -> None:
    with pytest.raises(ValidationError):
        CreatorIn(handle="Mayu", twitch_login="mayu_lol", socials={"myspace": "https://a.b"})  # type: ignore[dict-item]


@pytest.mark.parametrize("url", ["javascript:alert(1)", "mayu.example", "https://"])
def test_lien_de_reseau_uniquement_http_et_nomme_le_reseau(url: str) -> None:
    with pytest.raises(ValidationError, match="instagram"):
        CreatorIn(handle="Mayu", twitch_login="mayu_lol", socials={"instagram": url})


def test_avatar_importe_ou_lien_http_seulement() -> None:
    def make(url: str) -> CreatorIn:
        return CreatorIn(handle="M", twitch_login="mayu_lol", avatar_url=url)

    assert make("/media/" + "a" * 32 + ".png").avatar_url is not None
    assert make("https://cdn.example/a.png").avatar_url is not None
    with pytest.raises(ValidationError, match="http"):
        make("javascript:alert(1)")
