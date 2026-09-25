import { useEffect, useRef, useState } from "react";
import { animate, motion, useInView, useReducedMotion } from "framer-motion";
import { useI18n } from "@/contexts/AppProviders";
import { HOME_COPY, pick } from "@/data/about";
import { STAFF_POSITIONS } from "@/data/teams";
import { SNAKE_GAP } from "@/components/ink/Ink";
import { useCreators } from "@/hooks/useCreators";
import { useEvents } from "@/hooks/useEvents";
import { useTeams } from "@/hooks/useTeams";
import { Reveal } from "./HomeShared";

/*
  Chiffres clés : tous calculés depuis la base (jamais saisis à la main), donc toujours
  à jour. Un chiffre inconnu (API injoignable) ou nul n'est pas affiché ; sans aucun
  chiffre, la bande disparaît.
*/

/** Compte de 0 à `to` quand l'élément entre dans l'écran ; sans animation si le visiteur les évite. */
function CountUp({ to }: { to: number }) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const [value, setValue] = useState(reduce ? to : 0);
  useEffect(() => {
    if (reduce) {
      setValue(to);
      return;
    }
    if (!inView) return;
    const controls = animate(0, to, { duration: 1.4, ease: [0.22, 1, 0.36, 1], onUpdate: (v) => setValue(Math.round(v)) });
    return () => controls.stop();
  }, [inView, reduce, to]);
  return (
    <span ref={ref} className="tabular-nums">
      {value}
    </span>
  );
}

/** Un chiffre dans un anneau ouvert (l'ouverture du « C » du logo), qui se trace à l'arrivée. */
function Figure({ value, label }: { value: number; label: string }) {
  const reduce = useReducedMotion();
  return (
    <li className="flex flex-col items-center bg-background px-4 py-8 text-center">
      <div className="relative grid size-32 place-items-center sm:size-36">
        <svg aria-hidden="true" viewBox="0 0 100 100" className="absolute inset-0 -rotate-[50deg] text-primary">
          <circle cx="50" cy="50" r="44" fill="none" stroke="var(--border)" strokeWidth="2" pathLength="1" strokeDasharray={`${1 - SNAKE_GAP} 1`} />
          <motion.circle
            cx="50"
            cy="50"
            r="44"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            initial={reduce ? false : { pathLength: 0 }}
            whileInView={{ pathLength: 1 - SNAKE_GAP }}
            viewport={{ once: true }}
            transition={{ duration: reduce ? 0 : 1.4, ease: [0.22, 1, 0.36, 1] }}
          />
        </svg>
        <span className="font-display text-5xl leading-none sm:text-6xl">
          <CountUp to={value} />
        </span>
      </div>
      <span className="mt-4 text-xs font-semibold uppercase tracking-[.16em] text-muted-foreground">{label}</span>
    </li>
  );
}

export function KeyFigures() {
  const { locale } = useI18n();
  const { teams } = useTeams();
  const { events } = useEvents();
  const { creators } = useCreators();
  const copy = HOME_COPY.figures;

  const players = teams?.flatMap((team) => team.players).filter((player) => !STAFF_POSITIONS.includes(player.position as never));
  const figures = [
    { key: "teams", value: teams?.length, label: pick(copy.teams, locale) },
    { key: "players", value: players?.length, label: pick(copy.players, locale) },
    { key: "events", value: events?.length, label: pick(copy.events, locale) },
    { key: "creators", value: creators?.length, label: pick(copy.creators, locale) },
  ].filter((figure): figure is { key: string; value: number; label: string } => !!figure.value);

  if (figures.length === 0) return null;
  return (
    <Reveal>
      <section className="site-container pt-16" aria-label={pick(copy.label, locale)}>
        <ul className="grid grid-cols-2 gap-px overflow-hidden border border-border bg-border lg:grid-cols-[repeat(auto-fit,minmax(0,1fr))]">
          {figures.map((figure) => (
            <Figure key={figure.key} value={figure.value} label={figure.label} />
          ))}
        </ul>
      </section>
    </Reveal>
  );
}
