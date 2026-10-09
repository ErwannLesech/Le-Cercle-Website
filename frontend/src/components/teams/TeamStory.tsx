import { useEffect, useRef, type RefObject } from "react";
import { ArrowUpRight } from "lucide-react";
import { useI18n } from "@/contexts/AppProviders";
import { cn } from "@/lib/utils";
import { honours, localizedMilestone, placeLabel, type Milestone, type MilestoneKind } from "@/data/teams";
import { formatDate } from "@/lib/format";

/*
  L'histoire d'une équipe, saisie par l'administration (aucun lien automatique
  avec les événements : une équipe du Cercle n'est pas identifiable dans un
  bracket saisi en texte libre).

  Deux lectures des mêmes jalons :
  - la frise verticale, du plus récent au plus ancien ; les pastilles sont
    ouvertes et le trait passe derrière - encore un cercle. En pleine largeur,
    date d'un côté et étape de l'autre, en alternance ; en colonne (`compact`),
    tout se range à droite d'un trait posé à gauche ;
  - le palmarès, qui ne retient que les jalons portant un classement.
*/

const kindLabel = (kind: string, labels: Record<string, string>) => labels[kind as MilestoneKind] ?? labels.other;

/*
  Le trait rouge descend avec le défilement, de façon continue : à 0 % de la page il
  ne couvre que la première pastille, à 100 % il atteint la dernière. La frise d'une
  fiche d'équipe est collée en haut (sa position à l'écran ne change plus), on suit
  donc l'avancée dans la page entière ; sinon (mobile, frise qui défile avec la page),
  on suit sa propre position. Chaque pastille se remplit quand le trait l'atteint.
*/
function useScrollFill(ref: RefObject<HTMLOListElement | null>, deps: unknown) {
  useEffect(() => {
    const list = ref.current;
    if (!list) return;
    let frame = 0;

    const update = () => {
      frame = 0;
      const items = Array.from(list.querySelectorAll<HTMLElement>(".timeline-item"));
      if (items.length === 0) return;
      const centre = (item: HTMLElement) => item.offsetTop + 14; // centre de la pastille
      const start = centre(items[0]);
      const end = list.offsetHeight;

      let sticky = false;
      for (let node = list.parentElement; node && node !== document.body; node = node.parentElement)
        if (getComputedStyle(node).position === "sticky") sticky = true;

      let px: number;
      if (sticky) {
        const room = document.documentElement.scrollHeight - window.innerHeight;
        const progress = room > 0 ? Math.min(Math.max(window.scrollY / room, 0), 1) : 0;
        px = start + progress * (end - start);
      } else {
        px = list.getBoundingClientRect().top * -1 + window.innerHeight * 0.6;
      }
      px = Math.min(Math.max(px, start), end);

      list.style.setProperty("--timeline-fill", `${px}px`);
      items.forEach((item) => item.toggleAttribute("data-reached", centre(item) <= px + 0.5));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };

    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [ref, deps]);
}

export function TeamTimeline({ milestones, compact }: { milestones: Milestone[]; compact?: boolean }) {
  const { t, locale } = useI18n();
  const listRef = useRef<HTMLOListElement>(null);
  useScrollFill(listRef, milestones);

  if (milestones.length === 0)
    return <p className="border border-dashed border-border p-8 text-center text-sm text-muted-foreground">{t.teams.timelineEmpty}</p>;

  return (
    <ol ref={listRef} className={cn("timeline", compact && "is-compact")}>
      {milestones.map((milestone, index) => {
        const { title, detail } = localizedMilestone(milestone, locale);
        const place = placeLabel(milestone, locale);
        return (
          // Une étape sur deux bascule de côté ; sous 768 px, tout revient à droite du trait.
          <li key={milestone.id} className="timeline-item" data-side={index % 2 === 0 ? "right" : "left"}>
            <time className="timeline-date" dateTime={milestone.happened_on}>
              {formatDate(milestone.happened_on)}
            </time>
            <span className="timeline-dot" aria-hidden="true" />
            <div className="timeline-body">
              <span className="timeline-kind">{kindLabel(milestone.kind, t.teams.milestoneKinds)}</span>
              <h3 className="timeline-title font-display">{title}</h3>
              {(place || milestone.competition) && (
                <p className="timeline-result">
                  {place && (
                    <span className="timeline-place" data-place={milestone.place_to ? undefined : milestone.place}>
                      {place}
                    </span>
                  )}
                  {milestone.competition}
                </p>
              )}
              {detail && <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{detail}</p>}
              {milestone.url && (
                <a
                  href={milestone.url}
                  target="_blank"
                  rel="noopener"
                  className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {locale === "fr" ? "En savoir plus" : "Read more"}
                  <ArrowUpRight className="size-3.5" />
                </a>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function TeamHonours({ milestones }: { milestones: Milestone[] }) {
  const { t, locale } = useI18n();
  const rows = honours(milestones);

  if (rows.length === 0)
    return <p className="border border-dashed border-border p-8 text-center text-sm text-muted-foreground">{t.teams.honoursEmpty}</p>;

  return (
    <ul className="divide-y divide-border border-y border-border">
      {rows.map((milestone) => {
        const { title } = localizedMilestone(milestone, locale);
        return (
          <li key={milestone.id} className="honour-row">
            <span className="honour-place" data-place={milestone.place_to ? undefined : milestone.place}>
              {placeLabel(milestone, locale)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{milestone.competition ?? title}</span>
              {milestone.competition && <span className="block truncate text-xs text-muted-foreground">{title}</span>}
            </span>
            <time className="shrink-0 text-xs tabular-nums text-muted-foreground" dateTime={milestone.happened_on}>
              {formatDate(milestone.happened_on)}
            </time>
          </li>
        );
      })}
    </ul>
  );
}
