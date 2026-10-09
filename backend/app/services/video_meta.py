"""
Miniatures des vidéos intégrées (YouTube, Twitch, TikTok), résolues une seule
fois à l'enregistrement du post - jamais au rendu ni à la lecture publique
(même principe que le classement Riot, cf. CLAUDE.md : pas d'appel tiers dans
le chemin de rendu).

Nécessaire même pour YouTube (dont l'URL de miniature est pourtant
déterministe, cf. `frontend/src/lib/video.ts`) : les listes d'actualités
(page d'accueil, page Actualités) n'envoient que le résumé du post, sans
`video_url`, donc le frontend n'a pas de quoi calculer la vignette lui-même
à cet endroit - d'où l'écriture de `video_thumbnail_url` ici, pour tous les
fournisseurs, une bonne fois à l'enregistrement.

Toute erreur (réseau, contenu introuvable, identifiants Twitch absents) est
silencieuse : le post reste utilisable sans miniature.
"""

import re
import time
from urllib.parse import parse_qs, urlparse

import httpx

from app.core.config import settings

TIMEOUT_SECONDS = 5.0
TWITCH_THUMBNAIL_SIZE = (440, 248)
YOUTUBE_ID = re.compile(r"^[\w-]{11}$")

# Jeton d'application Twitch (client_credentials), mis en cache en mémoire :
# un seul processus backend (cf. contrainte n°1 du CLAUDE.md), pas besoin de
# Redis ni d'autre dépendance pour ce cache.
_twitch_token: tuple[str, float] | None = None


def _twitch_app_token(client: httpx.Client) -> str | None:
    global _twitch_token
    if not (settings.twitch_client_id and settings.twitch_client_secret):
        return None
    if _twitch_token and _twitch_token[1] > time.time() + 60:
        return _twitch_token[0]
    response = client.post(
        "https://id.twitch.tv/oauth2/token",
        data={
            "client_id": settings.twitch_client_id,
            "client_secret": settings.twitch_client_secret,
            "grant_type": "client_credentials",
        },
    )
    response.raise_for_status()
    payload = response.json()
    token = str(payload["access_token"])
    _twitch_token = (token, time.time() + float(payload.get("expires_in", 3600)))
    return token


def _twitch_thumbnail(video_url: str, client: httpx.Client) -> str | None:
    token = _twitch_app_token(client)
    if not token:
        return None
    parsed = urlparse(video_url)
    host = (parsed.hostname or "").lower().removeprefix("www.")
    segments = [part for part in parsed.path.split("/") if part]
    headers = {"Client-Id": settings.twitch_client_id, "Authorization": f"Bearer {token}"}

    slug: str | None = None
    if host == "clips.twitch.tv" and segments:
        slug = segments[0]
    elif len(segments) >= 3 and segments[1] == "clip":
        slug = segments[2]
    if slug:
        data = (
            client.get("https://api.twitch.tv/helix/clips", params={"id": slug}, headers=headers)
            .json()
            .get("data", [])
        )
        return data[0]["thumbnail_url"] if data else None

    if len(segments) == 2 and segments[0] == "videos" and segments[1].isdigit():
        data = (
            client.get(
                "https://api.twitch.tv/helix/videos", params={"id": segments[1]}, headers=headers
            )
            .json()
            .get("data", [])
        )
        template = data[0]["thumbnail_url"] if data else None
        if not template:
            return None
        width, height = TWITCH_THUMBNAIL_SIZE
        return template.replace("%{width}", str(width)).replace("%{height}", str(height))

    return None  # lien vers une chaîne (pas un clip/VOD précis) : pas de vignette fiable


def _tiktok_thumbnail(video_url: str, client: httpx.Client) -> str | None:
    response = client.get("https://www.tiktok.com/oembed", params={"url": video_url})
    response.raise_for_status()
    thumbnail = response.json().get("thumbnail_url")
    return str(thumbnail) if thumbnail else None


def _youtube_thumbnail(video_url: str) -> str | None:
    """Aucun appel réseau : même motif d'URL que `frontend/src/lib/video.ts`."""
    parsed = urlparse(video_url)
    host = (parsed.hostname or "").lower().removeprefix("www.")
    segments = [part for part in parsed.path.split("/") if part]
    video_id: str | None = None
    if host == "youtu.be":
        video_id = segments[0] if segments else None
    elif host in ("youtube.com", "youtube-nocookie.com"):
        if segments and segments[0] == "watch":
            video_id = parse_qs(parsed.query).get("v", [None])[0]
        elif segments and segments[0] in ("embed", "shorts", "live", "v"):
            video_id = segments[1] if len(segments) > 1 else None
    if video_id and YOUTUBE_ID.fullmatch(video_id):
        return f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"
    return None


def resolve(video_url: str, client: httpx.Client | None = None) -> str | None:
    """Miniature d'un lien YouTube, Twitch ou TikTok ; `None` sinon ou en cas d'échec."""
    host = (urlparse(video_url).hostname or "").lower().removeprefix("www.")
    if host in ("youtube.com", "youtu.be", "youtube-nocookie.com"):
        return _youtube_thumbnail(video_url)
    if host not in ("twitch.tv", "clips.twitch.tv", "tiktok.com", "vm.tiktok.com"):
        return None
    owns_client = client is None
    client = client or httpx.Client(timeout=TIMEOUT_SECONDS)
    try:
        if "twitch" in host:
            return _twitch_thumbnail(video_url, client)
        return _tiktok_thumbnail(video_url, client)
    except (httpx.HTTPError, KeyError, IndexError, ValueError, TypeError):
        return None
    finally:
        if owns_client:
            client.close()
