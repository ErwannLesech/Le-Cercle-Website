import httpx
import pytest

from app.core.config import settings
from app.services import discord


@pytest.fixture(autouse=True)
def _discord_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "discord_client_id", "client-id")
    monkeypatch.setattr(settings, "discord_client_secret", "client-secret")
    monkeypatch.setattr(settings, "discord_redirect_uri", "http://localhost/cb")


def _client(handler: httpx.MockTransport) -> httpx.Client:
    return httpx.Client(transport=handler)


def test_url_d_autorisation_ne_demande_que_l_identite() -> None:
    url = discord.build_authorize_url("nonce-1")
    assert url.startswith("https://discord.com/oauth2/authorize?")
    assert "scope=identify" in url and "state=nonce-1" in url
    assert "client_id=client-id" in url and "redirect_uri=http%3A%2F%2Flocalhost%2Fcb" in url


def test_profil_lu_apres_echange_du_code() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        if request.url.path.endswith("/oauth2/token"):
            return httpx.Response(200, json={"access_token": "jeton"})
        assert request.headers["Authorization"] == "Bearer jeton"
        return httpx.Response(
            200, json={"id": "1234567890", "username": "aton", "global_name": "Aton ☆"}
        )

    profile = discord.fetch_profile("le-code", _client(httpx.MockTransport(handler)))
    assert profile == discord.DiscordProfile("1234567890", "Aton ☆")
    token_request = seen[0]
    assert b"code=le-code" in token_request.content
    # Le secret est envoyé en authentification HTTP Basic, jamais dans l'URL.
    assert token_request.headers["Authorization"].startswith("Basic ")
    assert "client-secret" not in str(token_request.url)


def test_pseudo_de_repli_sans_nom_global() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/oauth2/token"):
            return httpx.Response(200, json={"access_token": "t"})
        return httpx.Response(200, json={"id": "42", "username": "erwann", "global_name": None})

    assert (
        discord.fetch_profile("c", _client(httpx.MockTransport(handler))).display_name == "erwann"
    )


@pytest.mark.parametrize(
    "token_response",
    [
        httpx.Response(400, json={"error": "invalid_grant"}),
        httpx.Response(200, json={"pas": "de jeton"}),
        httpx.Response(200, text="pas du json"),
    ],
)
def test_reponses_inutilisables_levent_une_erreur_discord(token_response: httpx.Response) -> None:
    client = _client(httpx.MockTransport(lambda request: token_response))
    with pytest.raises(discord.DiscordError):
        discord.fetch_profile("c", client)


def test_identifiant_non_numerique_refuse() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/oauth2/token"):
            return httpx.Response(200, json={"access_token": "t"})
        return httpx.Response(200, json={"id": "abc'; DROP", "username": "x"})

    with pytest.raises(discord.DiscordError):
        discord.fetch_profile("c", _client(httpx.MockTransport(handler)))


def test_erreur_reseau_levee_en_erreur_discord() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("réseau coupé")

    with pytest.raises(discord.DiscordError):
        discord.fetch_profile("c", _client(httpx.MockTransport(handler)))
