import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Expand, Medal } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/contexts/AppProviders";
import type { EventImage, Result } from "@/data/events";
import { cn } from "@/lib/utils";

const pad = (place: number) => String(place).padStart(2, "0");
/** « 04 » pour une place seule, « 05–08 » pour une plage (équipes sorties au même tour d'un arbre). */
const rangeLabel = (result: Pick<Result, "place" | "place_to">, format: (n: number) => string = pad) =>
  result.place_to ? `${format(result.place)}–${format(result.place_to)}` : format(result.place);

/*
  Podium : la 1re marche au centre et la plus haute, la 2e à gauche un cran plus bas, la 3e à droite
  encore plus bas (sur mobile, elles s'empilent dans l'ordre 1, 2, 3). Le décalage vertical est fixe
  (`md:mt-*`) : il ne dépend pas du contenu, une marche à deux noms ex æquo ne remonte donc jamais au-dessus
  de la précédente. Les hauteurs minimales alignent les bas quand les noms sont courts. L'ordre visuel ne
  dépend que des classes `md:order-*` : le DOM reste dans l'ordre des places, celui que lisent les lecteurs d'écran.
*/
const PODIUM_STEPS = [
  { place: 1, layout: "md:order-2 md:mt-0 md:min-h-[15rem]", numeral: "text-7xl" },
  { place: 2, layout: "md:order-1 md:mt-8 md:min-h-[13rem]", numeral: "text-6xl" },
  { place: 3, layout: "md:order-3 md:mt-16 md:min-h-[11rem]", numeral: "text-6xl" },
] as const;
const PODIUM_COLUMNS = { 1: "md:mx-auto md:max-w-sm", 2: "md:grid-cols-2", 3: "md:grid-cols-3" } as const;

/** Les résultats de même plage (ex. les quatre équipes sorties en quarts : 5 à 8) sur une seule ligne. */
function groupByRange(results: Result[]): { label: string; entries: Result[] }[] {
  const groups = new Map<string, { label: string; entries: Result[] }>();
  for (const result of results) {
    const key = `${result.place}-${result.place_to ?? ""}`;
    const group = groups.get(key) ?? { label: rangeLabel(result), entries: [] };
    group.entries.push(result);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** Podium (les trois premières places) puis le reste du classement, avec plages de places (« 5–8 »). */
export function ResultsBlock({ results }: { results: Result[] }) {
  const { t } = useI18n();
  const steps = PODIUM_STEPS.map((step) => ({ ...step, entries: results.filter((r) => r.place === step.place) })).filter(
    (step) => step.entries.length > 0,
  );
  const others = results.filter((r) => r.place > PODIUM_STEPS.length);
  const placeText = (r: Result) =>
    r.place_to
      ? t.events.placeRange.replace("%s", String(r.place)).replace("%s", String(r.place_to))
      : t.events.place.replace("%s", String(r.place));
  return (
    <div className="space-y-8">
      {steps.length > 0 && (
        <ol
          aria-label={t.events.podium}
          className={cn("grid gap-3 md:items-start", PODIUM_COLUMNS[steps.length as 1 | 2 | 3])}
        >
          {steps.map((step) => (
            <li key={step.place} data-place={step.place} className={cn("podium-step flex flex-col p-5", step.layout)}>
              <div className="flex items-start justify-between gap-3">
                <span className={cn("podium-medal font-display leading-none", step.numeral)} aria-hidden="true">
                  {step.place}
                </span>
                <span className="flex items-center gap-2">
                  {step.entries[0].place_to && (
                    <span className="status-chip" aria-hidden="true">
                      {rangeLabel(step.entries[0], String)}
                    </span>
                  )}
                  <Medal className="podium-medal size-7" aria-hidden="true" />
                </span>
              </div>
              <span className="sr-only">{placeText(step.entries[0])}</span>
              <ul className="mt-5 space-y-3">
                {step.entries.map((entry, index) => (
                  <li key={`${entry.name}-${index}`}>
                    <p className="font-display text-3xl leading-tight">{entry.name}</p>
                    {entry.detail && <p className="mt-0.5 text-sm text-muted-foreground">{entry.detail}</p>}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
      {others.length > 0 && (
        <ol className="divide-y divide-border border-y border-border">
          {groupByRange(others).map((group) => (
            <li key={group.label} className="flex items-baseline gap-4 py-3">
              <span className="w-20 shrink-0 font-display text-xl tabular-nums text-muted-foreground">
                {group.label}
                <span className="sr-only"> {placeText(group.entries[0])}</span>
              </span>
              {group.entries.length === 1 ? (
                <>
                  <span className="font-medium">{group.entries[0].name}</span>
                  {group.entries[0].detail && (
                    <span className="ml-auto text-sm text-muted-foreground">{group.entries[0].detail}</span>
                  )}
                </>
              ) : (
                <ul className="flex flex-wrap gap-x-5 gap-y-1">
                  {group.entries.map((entry, index) => (
                    <li key={`${entry.name}-${index}`}>
                      <span className="font-medium">{entry.name}</span>
                      {entry.detail && <span className="ml-1.5 text-sm text-muted-foreground">{entry.detail}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Visuels de l'événement (résultats du graphiste, photos) : grille, puis agrandissement plein écran. */
export function EventGallery({ images }: { images: EventImage[] }) {
  const { t } = useI18n();
  const [open, setOpen] = useState<number | null>(null);
  const step = useCallback(
    (delta: number) => setOpen((current) => (current === null ? null : (current + delta + images.length) % images.length)),
    [images.length],
  );

  useEffect(() => {
    if (open === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight") step(1);
      if (event.key === "ArrowLeft") step(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, step]);

  const current = open === null ? null : images[open];
  return (
    <>
      <ul className="columns-2 gap-3 md:columns-3">
        {images.map((image, index) => (
          <li key={`${image.url}-${index}`} className="mb-3 break-inside-avoid">
            <button
              type="button"
              onClick={() => setOpen(index)}
              aria-label={`${t.events.openImage}${image.caption ? ` : ${image.caption}` : ""}`}
              className="group relative block w-full overflow-hidden border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <img
                src={image.url}
                alt={image.caption ?? ""}
                loading="lazy"
                referrerPolicy="no-referrer"
                className="w-full transition-transform duration-500 group-hover:scale-[1.02]"
              />
              <span className="absolute right-2 top-2 grid size-8 place-items-center bg-background/85 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                <Expand className="size-4" />
              </span>
            </button>
            {image.caption && <p className="mt-1.5 text-xs text-muted-foreground">{image.caption}</p>}
          </li>
        ))}
      </ul>

      <Dialog open={current !== null} onOpenChange={(value) => !value && setOpen(null)}>
        <DialogContent className="max-w-5xl gap-3 p-3 sm:p-4">
          <DialogTitle className="sr-only">{current?.caption ?? t.events.gallery}</DialogTitle>
          <DialogDescription className="sr-only">{t.events.gallery}</DialogDescription>
          {current && (
            <div className="relative">
              <img
                src={current.url}
                alt={current.caption ?? ""}
                referrerPolicy="no-referrer"
                className="mx-auto max-h-[78vh] w-auto max-w-full object-contain"
              />
              {images.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => step(-1)}
                    aria-label={t.events.prevImage}
                    className="absolute left-1 top-1/2 grid size-10 -translate-y-1/2 place-items-center bg-background/85 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <ChevronLeft />
                  </button>
                  <button
                    type="button"
                    onClick={() => step(1)}
                    aria-label={t.events.nextImage}
                    className="absolute right-1 top-1/2 grid size-10 -translate-y-1/2 place-items-center bg-background/85 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <ChevronRight />
                  </button>
                </>
              )}
            </div>
          )}
          {current?.caption && <p className="text-center text-sm text-muted-foreground">{current.caption}</p>}
        </DialogContent>
      </Dialog>
    </>
  );
}
