import time

import pytest
from jose import jwt

from app.core import security
from app.core.config import settings


@pytest.fixture(autouse=True)
def _secret(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "secret_key", "cle-de-test")


def test_session_aller_retour() -> None:
    token = security.create_session_token("abc-123")
    assert security.read_session_token(token) == "abc-123"


def test_session_signee_avec_une_autre_cle_est_refusee() -> None:
    forged = jwt.encode({"typ": "session", "sub": "x", "exp": time.time() + 60}, "autre-cle")
    assert security.read_session_token(forged) is None


def test_session_expiree_est_refusee(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "session_max_age_seconds", -10)
    assert security.read_session_token(security.create_session_token("abc")) is None


def test_un_jeton_d_etat_ne_sert_pas_de_session() -> None:
    _, state_token = security.create_oauth_state("login", None)
    assert security.read_session_token(state_token) is None


def test_un_jeton_de_session_ne_sert_pas_d_etat() -> None:
    assert security.read_oauth_state(security.create_session_token("abc"), "n") is None


def test_etat_oauth_aller_retour() -> None:
    nonce, token = security.create_oauth_state("signup", "/admin/actualites")
    assert security.read_oauth_state(token, nonce) == ("signup", "/admin/actualites")


def test_etat_oauth_refuse_un_nonce_different() -> None:
    _, token = security.create_oauth_state("login", None)
    assert security.read_oauth_state(token, "autre-nonce") is None


@pytest.mark.parametrize(
    "value", ["https://evil.example", "//evil.example", "/\\evil", "admin", ""]
)
def test_chemin_de_retour_externe_ou_invalide_est_ignore(value: str) -> None:
    assert security.safe_next_path(value) is None


def test_chemin_de_retour_interne_est_conserve() -> None:
    assert security.safe_next_path("/admin/actualites?x=1") == "/admin/actualites?x=1"
