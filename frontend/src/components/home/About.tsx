import { Link } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { useI18n } from "@/contexts/AppProviders";
import { HISTORY, HOME_COPY, ORG_BRANCHES, ORG_HEAD, pick, type OrgMember } from "@/data/about";
import { STAFF_POSITIONS } from "@/data/teams";
import { useCreators } from "@/hooks/useCreators";
import { useEvents } from "@/hooks/useEvents";
import { useTeams } from "@/hooks/useTeams";
import { initialsOf } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Reveal, SectionHeader } from "./HomeShared";

/*
  « La structure » : chiffres, histoire, organigramme. Ton sobre : pas de manifeste, des
  chiffres calculés depuis la base (jamais saisis à la main : un chiffre inconnu ou nul
  n'est pas affiché) et un contenu éditorial qui vient de data/about.ts.
*/

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

function Figures() {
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
    <dl aria-label={pick(copy.label, locale)} className="mb-16 flex flex-wrap gap-x-12 gap-y-6 border-y border-border py-6">
      {figures.map((figure) => (
        <div key={figure.key} className="flex items-baseline gap-3">
          <dd className="order-first font-display text-4xl tabular-nums leading-none">{figure.value}</dd>
          <dt className="text-xs font-semibold uppercase tracking-[.16em] text-muted-foreground">{figure.label}</dt>
        </div>
      ))}
    </dl>
  );
}

/** Frise courte : horizontale dès `md` (un chapitre par colonne), verticale sur mobile. */
function History() {
  const { locale } = useI18n();
  const reduce = useReducedMotion();
  if (HISTORY.length === 0) return null;
  return (
    <div>
      <h3 className="mb-8 font-display text-2xl text-muted-foreground sm:text-3xl">{pick(HOME_COPY.about.history, locale)}</h3>
      <ol className="grid gap-8 md:grid-flow-col md:auto-cols-fr md:gap-6">
        {HISTORY.map((chapter, index) => (
          <motion.li
            key={index}
            initial={reduce ? false : { opacity: 0, y: 12 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.4 }}
            transition={{ duration: reduce ? 0 : 0.45, delay: reduce ? 0 : index * 0.06, ease: [0.22, 1, 0.36, 1] }}
            className="relative border-l border-border pl-5 md:border-l-0 md:border-t md:pl-0 md:pt-6"
          >
            <span
              aria-hidden="true"
              className="absolute -left-[5px] top-1 size-2.5 rounded-full border-2 border-primary bg-background md:-top-[6px] md:left-0"
            />
            <p className="text-xs font-semibold uppercase tracking-[.18em] text-primary">
              {pick(HOME_COPY.about.chapter, locale)} {ROMAN[index] ?? index + 1}
              {chapter.when && <span className="ml-2 text-muted-foreground">· {chapter.when}</span>}
            </p>
            <h4 className="mt-2 font-display text-2xl leading-tight">{pick(chapter.title, locale)}</h4>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{pick(chapter.text, locale)}</p>
          </motion.li>
        ))}
      </ol>
    </div>
  );
}

function OrgNode({ member, head }: { member: OrgMember; head?: boolean }) {
  const { locale } = useI18n();
  const role = pick(member.role, locale);
  const body = (
    <>
      <span
        className={cn(
          "grid shrink-0 place-items-center overflow-hidden rounded-full border bg-secondary font-display",
          head ? "size-14 text-xl" : "size-10 text-sm",
          member.vacant ? "border-dashed text-muted-foreground" : "border-border",
        )}
      >
        {member.avatar ? (
          <img src={member.avatar} alt="" loading="lazy" className="size-full object-cover" />
        ) : member.name ? (
          initialsOf(member.name)
        ) : (
          "?"
        )}
      </span>
      <span className="min-w-0 text-left">
        <span className={cn("block truncate font-display leading-tight", head ? "text-2xl" : "text-lg")}>
          {member.name ?? role}
        </span>
        <span className="block truncate text-[11px] font-semibold uppercase tracking-[.14em] text-primary">
          {member.name ? role : pick(HOME_COPY.about.vacant, locale)}
        </span>
      </span>
    </>
  );
  const box = cn(
    "flex items-center gap-3 border bg-background px-4 py-3",
    member.vacant ? "border-dashed border-border hover:border-primary" : "border-border",
  );
  return member.vacant ? (
    <Link to="/recrutement" className={cn(box, "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}>
      {body}
    </Link>
  ) : (
    <div className={box}>{body}</div>
  );
}

/** Organigramme : la tête, un pôle par branche. Les traits sont en CSS (cf. .org-tree). */
function Org() {
  const { locale } = useI18n();
  const branches = ORG_BRANCHES.filter((branch) => branch.members.length > 0);
  return (
    <div>
      <h3 className="mb-8 font-display text-2xl text-muted-foreground sm:text-3xl">{pick(HOME_COPY.about.org, locale)}</h3>
      <div className="org-tree">
        <div className="org-head">
          <OrgNode member={ORG_HEAD} head />
        </div>
        <ul className="org-branches" data-count={branches.length}>
          {branches.map((branch, index) => (
            <li key={index} className="org-branch">
              <p className="mb-3 text-[11px] font-semibold uppercase tracking-[.18em] text-muted-foreground">{pick(branch.title, locale)}</p>
              <ul className="space-y-2">
                {branch.members.map((member, i) => (
                  <li key={i}>
                    <OrgNode member={member} />
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function AboutSection() {
  const { locale } = useI18n();
  return (
    <section className="site-section site-container">
      <Reveal>
        <SectionHeader index="05" title={pick(HOME_COPY.about.title, locale)} />
        <Figures />
        <History />
      </Reveal>
      <Reveal className="mt-20">
        <Org />
      </Reveal>
    </section>
  );
}
