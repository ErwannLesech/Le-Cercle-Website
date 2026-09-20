/*
  Lien vidéo saisi dans le CMS → adresse d'intégration (iframe).

  Fournisseurs reconnus : YouTube, Vimeo, Twitch (vidéo, clip, chaîne),
  TikTok. Tout autre lien renvoie null : le site affiche alors seulement le
  lien et le texte d'accompagnement. YouTube passe par le domaine
  « nocookie » et Vimeo en mode « do not track » ; le lecteur n'est de toute
  façon chargé qu'après un clic (cf. VideoEmbed.tsx) — seule la miniature
  s'affiche sans interaction.

  Miniatures : YouTube se calcule ici (URL déterministe, aucun appel réseau).
  Twitch et TikTok n'ont pas de motif d'URL public fiable : leur miniature
  est résolue une fois côté backend à l'enregistrement du post
  (`video_thumbnail_url`, cf. app/services/video_meta.py) et transmise avec
  le post plutôt que recalculée ici.
*/

export type VideoProvider = "youtube" | "vimeo" | "twitch" | "tiktok";
export type VideoSource = { provider: VideoProvider; embedUrl: string; thumbnailUrl?: string };

export const PROVIDER_LABEL: Record<VideoProvider, string> = {
  youtube: "YouTube",
  vimeo: "Vimeo",
  twitch: "Twitch",
  tiktok: "TikTok",
};

const YOUTUBE_ID = /^[\w-]{11}$/;
const TWITCH_LOGIN = /^\w{2,25}$/;
const TWITCH_RESERVED = new Set(["videos", "directory", "downloads", "jobs", "turbo", "settings"]);
const TIKTOK_VIDEO_ID = /^\d+$/;

function youtubeId(host: string, segments: string[], params: URLSearchParams): string | null {
  if (host === "youtu.be") return segments[0] ?? null;
  if (host !== "youtube.com" && host !== "youtube-nocookie.com") return null;
  if (segments[0] === "watch") return params.get("v");
  if (["embed", "shorts", "live", "v"].includes(segments[0])) return segments[1] ?? null;
  return null;
}

/** `parentHost` : nom de domaine du site, exigé par Twitch pour autoriser l'intégration. */
export function parseVideoUrl(raw: string, parentHost: string): VideoSource | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, "");
  const segments = url.pathname.split("/").filter(Boolean);
  const parent = encodeURIComponent(parentHost);

  const youtube = youtubeId(host, segments, url.searchParams);
  if (youtube && YOUTUBE_ID.test(youtube))
    return {
      provider: "youtube",
      embedUrl: `https://www.youtube-nocookie.com/embed/${youtube}?rel=0`,
      thumbnailUrl: `https://i.ytimg.com/vi/${youtube}/hqdefault.jpg`,
    };

  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const id = [...segments].reverse().find((segment) => /^\d+$/.test(segment));
    if (id) return { provider: "vimeo", embedUrl: `https://player.vimeo.com/video/${id}?dnt=1` };
    return null;
  }

  if (host === "twitch.tv" || host === "clips.twitch.tv") {
    const base = "autoplay=false&parent=" + parent;
    if (host === "clips.twitch.tv" && segments[0])
      return { provider: "twitch", embedUrl: `https://clips.twitch.tv/embed?clip=${encodeURIComponent(segments[0])}&${base}` };
    if (segments[0] === "videos" && /^\d+$/.test(segments[1] ?? ""))
      return { provider: "twitch", embedUrl: `https://player.twitch.tv/?video=v${segments[1]}&${base}` };
    if (segments[1] === "clip" && segments[2])
      return { provider: "twitch", embedUrl: `https://clips.twitch.tv/embed?clip=${encodeURIComponent(segments[2])}&${base}` };
    if (segments.length === 1 && TWITCH_LOGIN.test(segments[0]) && !TWITCH_RESERVED.has(segments[0].toLowerCase()))
      return { provider: "twitch", embedUrl: `https://player.twitch.tv/?channel=${segments[0]}&${base}` };
  }

  if (host === "tiktok.com" || host === "vm.tiktok.com") {
    // /@pseudo/video/{id} (lien complet) ou /{id} (lien court vm.tiktok.com, déjà résolu par le backend).
    const id = segments.find((segment) => TIKTOK_VIDEO_ID.test(segment));
    if (id) return { provider: "tiktok", embedUrl: `https://www.tiktok.com/embed/v2/${id}` };
  }
  return null;
}
