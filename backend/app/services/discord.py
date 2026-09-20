"""
Connexion Discord (OAuth2, flux « code d'autorisation », scope `identify`).

On ne demande que l'identité (identifiant + pseudo) : ni email, ni serveurs.
Le code Discord est échangé côté backend, le secret client ne quitte jamais
le serveur.
"""

from dataclasses import dataclass
from urllib.parse import urlencode

import httpx

from app.core.config import settings

DISCORD_API = "https://discord.com/api/v10"
AUTHORIZE_URL = "https://discord.com/oauth2/authorize"
TIMEOUT_SECONDS = 10.0


class DiscordError(Exception):
    """Échec de la communication avec Discord (réseau, code refusé, réponse inattendue)."""


@dataclass(frozen=True)
class DiscordProfile:
    discord_id: str
    display_name: str
    avatar_url: str | None = None
    banner_url: str | None = None


def _cdn_asset_url(kind: str, discord_id: str, asset_hash: str | None) -> str | None:
    """URL d'un avatar/bannière Discord ; animée (.gif) si le hash commence par `a_`."""
    if not asset_hash:
        return None
    extension = "gif" if asset_hash.startswith("a_") else "png"
    return f"https://cdn.discordapp.com/{kind}/{discord_id}/{asset_hash}.{extension}?size=512"


def is_configured() -> bool:
    return bool(settings.discord_client_id and settings.discord_client_secret)


def build_authorize_url(state: str) -> str:
    query = urlencode(
        {
            "client_id": settings.discord_client_id,
            "redirect_uri": settings.discord_redirect_uri,
            "response_type": "code",
            "scope": "identify",
            "state": state,
            "prompt": "none",  # pas de nouvel écran de consentement si déjà autorisé
        }
    )
    return f"{AUTHORIZE_URL}?{query}"


def fetch_profile(code: str, client: httpx.Client | None = None) -> DiscordProfile:
    """Échange le code contre un jeton, puis lit le profil Discord de la personne."""
    owns_client = client is None
    client = client or httpx.Client(timeout=TIMEOUT_SECONDS)
    try:
        token_response = client.post(
            f"{DISCORD_API}/oauth2/token",
            data={
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": settings.discord_redirect_uri,
            },
            auth=(settings.discord_client_id, settings.discord_client_secret),
        )
        token_response.raise_for_status()
        access_token = token_response.json()["access_token"]
        profile_response = client.get(
            f"{DISCORD_API}/users/@me", headers={"Authorization": f"Bearer {access_token}"}
        )
        profile_response.raise_for_status()
        profile = profile_response.json()
        discord_id = str(profile["id"])
        name = str(profile.get("global_name") or profile["username"]).strip()
        avatar_url = _cdn_asset_url("avatars", discord_id, profile.get("avatar"))
        banner_url = _cdn_asset_url("banners", discord_id, profile.get("banner"))
    except (httpx.HTTPError, KeyError, ValueError, TypeError) as error:
        raise DiscordError("Réponse Discord inutilisable") from error
    finally:
        if owns_client:
            client.close()
    if not discord_id.isdigit() or len(discord_id) > 20 or not name:
        raise DiscordError("Profil Discord invalide")
    return DiscordProfile(
        discord_id=discord_id,
        display_name=name[:64],
        avatar_url=avatar_url,
        banner_url=banner_url,
    )
