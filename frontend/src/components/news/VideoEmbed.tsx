import { useEffect, useMemo, useState } from "react";
import { ExternalLink, Play } from "lucide-react";
import { useI18n } from "@/contexts/AppProviders";
import { Button } from "@/components/ui/button";
import { PROVIDER_LABEL, parseVideoUrl } from "@/lib/video";

/**
 * Vidéo d'une actualité. La miniature s'affiche sans interaction ; le lecteur
 * du fournisseur, lui, n'est chargé qu'après un clic explicite (la page
 * n'appelle donc aucun lecteur tiers - ni cookie de lecture - tant que la
 * personne n'a pas choisi de regarder). Lien non reconnu : simple lien.
 */
export function VideoEmbed({
  url,
  title,
  thumbnailUrl,
}: {
  url: string;
  title: string;
  thumbnailUrl?: string | null;
}) {
  const { t } = useI18n();
  const [playing, setPlaying] = useState(false);
  const source = useMemo(() => parseVideoUrl(url, location.hostname), [url]);
  const thumbnail = thumbnailUrl ?? source?.thumbnailUrl;
  useEffect(() => setPlaying(false), [url]);

  if (!source)
    return (
      <div className="flex flex-col items-start gap-4 border border-border bg-surface p-6">
        <p className="text-sm text-muted-foreground">{t.news.videoLinkOnly}</p>
        <Button asChild variant="outline">
          <a href={url} target="_blank" rel="noopener noreferrer">
            {t.news.openVideo}
            <ExternalLink />
          </a>
        </Button>
      </div>
    );

  const provider = PROVIDER_LABEL[source.provider];
  return (
    <figure>
      <div className="relative aspect-video overflow-hidden border border-border bg-surface">
        {playing ? (
          <iframe
            src={source.embedUrl}
            title={title}
            className="absolute inset-0 size-full"
            allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        ) : (
          <button
            type="button"
            onClick={() => setPlaying(true)}
            aria-label={`${t.news.playVideo} - ${title}`}
            className="video-facade group absolute inset-0 grid place-items-center bg-cover bg-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            style={thumbnail ? { backgroundImage: `url(${JSON.stringify(thumbnail)})` } : undefined}
          >
            {thumbnail && <span aria-hidden="true" className="absolute inset-0 bg-background/40 transition-colors group-hover:bg-background/25" />}
            <span className="relative flex flex-col items-center gap-3 text-center">
              <span className="grid size-16 place-items-center rounded-full border-2 border-primary bg-background/80 text-primary transition-transform duration-300 group-hover:scale-110">
                <Play className="ml-1 size-6 fill-current" />
              </span>
              <span className="font-display text-xl">{t.news.playVideo}</span>
              <span className="px-4 text-xs text-muted-foreground">{t.news.videoConsent.replace("%s", provider)}</span>
            </span>
          </button>
        )}
      </div>
      <figcaption className="mt-2 flex justify-end">
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          {t.news.watchOn.replace("%s", provider)}
          <ExternalLink className="size-3" />
        </a>
      </figcaption>
    </figure>
  );
}
