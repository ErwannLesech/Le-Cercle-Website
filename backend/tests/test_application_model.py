import re

import pytest
from pydantic import ValidationError

from app.db.schema import TABLES
from app.models.application import (
    APPLICATION_ROLES,
    LINK_REQUIRED_ROLES,
    ROLE_LABELS_FR,
    ApplicationIn,
    contact_email,
)

MOTIVATION = "Je joue support depuis trois saisons et je cherche une structure sérieuse."


def application(**overrides: object) -> dict[str, object]:
    return {
        "role_sought": "coach",
        "handle": "Nova",
        "contact": "nova#0001",
        "motivation": MOTIVATION,
        "consent": True,
        **overrides,
    }


def errors_of(**overrides: object) -> dict[str, str]:
    with pytest.raises(ValidationError) as raised:
        ApplicationIn(**application(**overrides))  # type: ignore[arg-type]
    return {str(error["loc"][0]): error["msg"] for error in raised.value.errors()}


# --- Rôles : une seule liste, reprise à plusieurs endroits --------------------


def test_roles_du_modele_et_contrainte_de_la_base_alignes() -> None:
    check = dict(TABLES["applications"])["role_sought"]
    in_database = re.findall(r"'(\w+)'", check.split("IN", 1)[1])
    assert in_database == list(APPLICATION_ROLES)


def test_chaque_role_a_un_libelle_et_les_liens_obligatoires_sont_des_roles_connus() -> None:
    assert set(ROLE_LABELS_FR) == set(APPLICATION_ROLES)
    assert LINK_REQUIRED_ROLES <= set(APPLICATION_ROLES)


# --- Validation ---------------------------------------------------------------


def test_candidature_valide_est_nettoyee() -> None:
    data = ApplicationIn(
        **application(  # type: ignore[arg-type]
            handle="  Nova   Prime ",
            contact=" nova@example.com ",
            motivation=f"  {MOTIVATION}\r\n\r\nMerci !  ",
        )
    )
    assert (data.handle, data.contact) == ("Nova Prime", "nova@example.com")
    assert data.motivation == f"{MOTIVATION}\n\nMerci !"
    assert data.link is None


def test_un_joueur_doit_donner_son_lien_opgg_meme_s_il_l_omet() -> None:
    assert "link" in errors_of(role_sought="player")
    assert "link" in errors_of(role_sought="player", link="   ")
    ok = ApplicationIn(
        **application(role_sought="player", link="https://www.op.gg/summoners/euw/Nova-EUW")  # type: ignore[arg-type]
    )
    assert ok.link == "https://www.op.gg/summoners/euw/Nova-EUW"


def test_un_createur_doit_donner_sa_chaine() -> None:
    assert "link" in errors_of(role_sought="creator")


def test_le_lien_reste_facultatif_pour_les_autres_roles() -> None:
    for role in set(APPLICATION_ROLES) - LINK_REQUIRED_ROLES:
        assert ApplicationIn(**application(role_sought=role)).link is None  # type: ignore[arg-type]


@pytest.mark.parametrize(
    "link",
    ["javascript:alert(1)", "data:text/html,x", "ftp://op.gg/x", "op.gg/x", "https://a b.gg", 42],
)
def test_lien_qui_n_est_pas_http_refuse(link: object) -> None:
    assert "link" in errors_of(link=link)


def test_consentement_obligatoire() -> None:
    assert "consent" in errors_of(consent=False)
    with pytest.raises(ValidationError):
        ApplicationIn(**{k: v for k, v in application().items() if k != "consent"})  # type: ignore[arg-type]


def test_role_inconnu_refuse() -> None:
    assert "role_sought" in errors_of(role_sought="admin")


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("handle", "x"),
        ("handle", "x" * 61),
        ("contact", "ab"),
        ("contact", "x" * 201),
        ("motivation", "trop court"),
        ("motivation", "x" * 2001),
        ("motivation", " " * 50),
    ],
)
def test_longueurs_refusees(field: str, value: str) -> None:
    assert field in errors_of(**{field: value})


def test_pseudo_et_contact_tiennent_sur_une_ligne_sans_caracteres_de_controle() -> None:
    data = ApplicationIn(
        **application(  # type: ignore[arg-type]
            handle="Nova\nPrime\u202e",  # saut de ligne + surcharge du sens de lecture
            contact="nova\r\nBcc: autre@example.com",
        )
    )
    assert data.handle == "Nova Prime"
    assert data.contact == "nova Bcc: autre@example.com"
    assert "\n" not in data.contact


def test_motivation_perd_ses_caracteres_de_controle_mais_garde_ses_paragraphes() -> None:
    data = ApplicationIn(
        **application(motivation="Bonjour\x00 à\u202e tous,\n\nvoici pourquoi je candidate.")
    )  # type: ignore[arg-type]
    assert data.motivation == "Bonjour à tous,\n\nvoici pourquoi je candidate."


def test_piege_a_robots_n_echoue_jamais_meme_tres_long() -> None:
    assert ApplicationIn(**application(website="x" * 5000)).website == "x" * 200  # type: ignore[arg-type]
    assert ApplicationIn(**application(website="")).website is None  # type: ignore[arg-type]


def test_email_du_contact_detecte_pour_le_repondre_a() -> None:
    assert contact_email("nova@example.com") == "nova@example.com"
    assert contact_email("nova#0001") is None
    assert contact_email("nova@example") is None
    assert contact_email("a b@example.com") is None
