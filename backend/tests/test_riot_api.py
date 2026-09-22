"""
Client de l'API Riot : routage des adresses, erreurs, nouvelles tentatives.

Riot est simulé (httpx.MockTransport) et le limiteur est remplacé par un double
qui note les appels sans faire attendre : on vérifie ici que RIEN ne part sans
passer par lui (CLAUDE.md, contrainte n°1), pas la mécanique d'attente
elle-même (cf. tests/test_rate_limiter.py).
"""

from collections.abc import Callable

import httpx
import pytest

from app.core.config import settings
from app.services import riot_api

PUUID = "puuid-de-test"


class FakeLimiter:
    """Limiteur qui n'attend pas, mais retient tout ce qui lui passe par les mains."""

    def __init__(self) -> None:
        self.calls: list[str] = []
        self.penalties: list[float] = []

    def acquire(self, method: str = "") -> float:
        self.calls.append(method)
        return 0.0

    def penalize(self, seconds: float, method: str = "") -> None:
        self.penalties.append(seconds)


@pytest.fixture(autouse=True)
def configured(monkeypatch: pytest.MonkeyPatch) -> FakeLimiter:
    monkeypatch.setattr(settings, "riot_api_key", "RGAPI-test")
    monkeypatch.setattr(settings, "riot_platform", "euw1")
    monkeypatch.setattr(riot_api.time, "sleep", lambda _: None)
    limiter = FakeLimiter()
    monkeypatch.setattr(riot_api, "get_limiter", lambda: limiter)
    return limiter


def mock_riot(
    monkeypatch: pytest.MonkeyPatch, handler: Callable[[httpx.Request], httpx.Response]
) -> list[httpx.Request]:
    seen: list[httpx.Request] = []

    def respond(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return handler(request)

    monkeypatch.setattr(
        riot_api, "_session", lambda: httpx.Client(transport=httpx.MockTransport(respond))
    )
    return seen


# --- Configuration et routage -----------------------------------------------


def test_sans_cle_aucun_appel_ne_part(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "riot_api_key", "")
    assert not riot_api.is_configured()
    with pytest.raises(riot_api.RiotAuthError):
        riot_api.summoner(PUUID)


def test_la_valeur_d_exemple_ne_compte_pas_comme_une_cle(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "riot_api_key", "changeme")
    assert not riot_api.is_configured()


@pytest.mark.parametrize(
    ("platform", "region"),
    [("euw1", "europe"), ("na1", "americas"), ("kr", "asia"), ("oc1", "sea")],
)
def test_region_de_la_plateforme(platform: str, region: str) -> None:
    assert riot_api.region_of(platform) == region


def test_plateforme_inconnue_retombe_sur_l_europe() -> None:
    assert riot_api.region_of("zz9") == "europe"


def test_riot_id_par_region_avec_la_cle_en_en_tete(monkeypatch: pytest.MonkeyPatch) -> None:
    seen = mock_riot(
        monkeypatch, lambda _: httpx.Response(200, json={"puuid": PUUID, "gameName": "R-One"})
    )
    assert riot_api.find_account("R-One", "euw")["puuid"] == PUUID
    request = seen[0]
    assert request.url.host == "europe.api.riotgames.com"
    assert request.url.path == "/riot/account/v1/accounts/by-riot-id/R-One/euw"
    assert request.headers["x-riot-token"] == "RGAPI-test"


def test_riot_id_avec_espaces_et_accents_est_encode(monkeypatch: pytest.MonkeyPatch) -> None:
    seen = mock_riot(monkeypatch, lambda _: httpx.Response(200, json={"puuid": PUUID}))
    riot_api.find_account("Élo du Cercle", "EUW")
    # `raw_path` : l'adresse réellement envoyée, avant décodage par httpx.
    assert seen[0].url.raw_path == (
        b"/riot/account/v1/accounts/by-riot-id/%C3%89lo%20du%20Cercle/EUW"
    )


def test_rang_et_invocateur_par_plateforme(monkeypatch: pytest.MonkeyPatch) -> None:
    seen = mock_riot(monkeypatch, lambda _: httpx.Response(200, json=[]))
    riot_api.league_entries(PUUID, platform="eun1")
    assert seen[0].url.host == "eun1.api.riotgames.com"
    assert seen[0].url.path == f"/lol/league/v4/entries/by-puuid/{PUUID}"


def test_historique_filtre_sur_une_file(monkeypatch: pytest.MonkeyPatch) -> None:
    seen = mock_riot(monkeypatch, lambda _: httpx.Response(200, json=["EUW1_1", "EUW1_2"]))
    assert riot_api.match_ids(PUUID, count=2, queue=420) == ["EUW1_1", "EUW1_2"]
    assert dict(seen[0].url.params) == {"start": "0", "count": "2", "queue": "420"}


def test_chaque_appel_passe_par_le_limiteur(
    monkeypatch: pytest.MonkeyPatch, configured: FakeLimiter
) -> None:
    mock_riot(monkeypatch, lambda _: httpx.Response(200, json={}))
    riot_api.summoner(PUUID)
    riot_api.league_entries(PUUID)
    assert configured.calls == ["summoner-v4.by-puuid", "league-v4.by-puuid"]


# --- Erreurs ----------------------------------------------------------------


def test_ressource_absente(monkeypatch: pytest.MonkeyPatch) -> None:
    mock_riot(monkeypatch, lambda _: httpx.Response(404, json={}))
    with pytest.raises(riot_api.RiotNotFound):
        riot_api.find_account("Inconnu", "EUW")


def test_aucune_partie_en_cours_n_est_pas_une_erreur(monkeypatch: pytest.MonkeyPatch) -> None:
    mock_riot(monkeypatch, lambda _: httpx.Response(404, json={}))
    assert riot_api.active_game(PUUID) is None


@pytest.mark.parametrize("code", [401, 403])
def test_cle_refusee_est_explicite(monkeypatch: pytest.MonkeyPatch, code: int) -> None:
    mock_riot(monkeypatch, lambda _: httpx.Response(code, json={}))
    with pytest.raises(riot_api.RiotAuthError, match="expirée"):
        riot_api.summoner(PUUID)


def test_429_suspend_les_appels_puis_reessaie(
    monkeypatch: pytest.MonkeyPatch, configured: FakeLimiter
) -> None:
    responses = [
        httpx.Response(429, headers={"Retry-After": "12"}),
        httpx.Response(200, json={"summonerLevel": 300}),
    ]
    mock_riot(monkeypatch, lambda _: responses.pop(0))
    assert riot_api.summoner(PUUID)["summonerLevel"] == 300
    assert configured.penalties == [12.0]


def test_retry_after_absurde_est_borne(
    monkeypatch: pytest.MonkeyPatch, configured: FakeLimiter
) -> None:
    responses = [
        httpx.Response(429, headers={"Retry-After": "99999"}),
        httpx.Response(200, json={}),
    ]
    mock_riot(monkeypatch, lambda _: responses.pop(0))
    riot_api.summoner(PUUID)
    assert configured.penalties == [riot_api.MAX_RETRY_AFTER_SECONDS]


def test_panne_de_riot_apres_plusieurs_tentatives(monkeypatch: pytest.MonkeyPatch) -> None:
    seen = mock_riot(monkeypatch, lambda _: httpx.Response(503, json={}))
    with pytest.raises(riot_api.RiotUnavailable):
        riot_api.summoner(PUUID)
    assert len(seen) == riot_api.MAX_ATTEMPTS


def test_riot_injoignable(monkeypatch: pytest.MonkeyPatch) -> None:
    def down(_: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("réseau coupé")

    mock_riot(monkeypatch, down)
    with pytest.raises(riot_api.RiotUnavailable):
        riot_api.summoner(PUUID)


def test_erreur_de_saisie_n_est_pas_reessayee(monkeypatch: pytest.MonkeyPatch) -> None:
    seen = mock_riot(monkeypatch, lambda _: httpx.Response(400, json={}))
    with pytest.raises(riot_api.RiotError):
        riot_api.summoner(PUUID)
    assert len(seen) == 1
