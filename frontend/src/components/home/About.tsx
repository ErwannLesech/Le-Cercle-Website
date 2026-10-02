import type { CSSProperties } from "react";
import { Link } from "react-router-dom";
import { LOGO_WHITE } from "@/components/brand/Logo";
import { SectionHead } from "@/components/da/SectionHead";
import { useI18n } from "@/contexts/AppProviders";
import { HISTORY, HOME_COPY, ORG_BRANCHES, ORG_HEAD, pick, type OrgBranch, type OrgMember } from "@/data/about";
import { useCreators } from "@/hooks/useCreators";
import { useEvents } from "@/hooks/useEvents";
import { useTeams } from "@/hooks/useTeams";
import { initialsOf } from "@/lib/format";
import { playerCount } from "@/lib/teamStatus";
import { cn } from "@/lib/utils";

/*
  « La structure » (kit : « 04 La structure (chiffres, frise I–IV, organigramme) »). Ton sobre : des chiffres
  calculés depuis la base (jamais saisis à la main : un chiffre inconnu ou nul n'est pas affiché) et un contenu
  éditorial qui vient de data/about.ts (aucune administration, Option A du CMS).
*/

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

function Figures() {
  const { locale } = useI18n();
  const { teams } = useTeams();
  const { events } = useEvents();
  const { creators } = useCreators();
  const copy = HOME_COPY.figures;
  const figures = [
    { key: "teams", value: teams?.length, label: pick(copy.teams, locale) },
    { key: "players", value: teams?.reduce((sum, team) => sum + playerCount(team), 0), label: pick(copy.players, locale) },
    { key: "events", value: events?.length, label: pick(copy.events, locale) },
    { key: "creators", value: creators?.length, label: pick(copy.creators, locale) },
  ].filter((figure): figure is { key: string; value: number; label: string } => !!figure.value);
  if (figures.length === 0) return null;
  return (
    <dl className="stats" aria-label={pick(copy.label, locale)} style={{ "--n": figures.length } as CSSProperties}>
      {figures.map((figure) => (
        <div key={figure.key} className="stat">
          <dd>
            <b className="count" data-to={figure.value}>
              {figure.value}
            </b>
          </dd>
          <dt>{figure.label}</dt>
        </div>
      ))}
    </dl>
  );
}

/** La frise d'histoire : un chapitre par colonne, un trait qui se dessine au scroll, le dernier chapitre encore ouvert. */
function History() {
  const { locale } = useI18n();
  if (HISTORY.length === 0) return null;
  return (
    <>
      <h3 className="sub-h">{pick(HOME_COPY.about.history, locale)}</h3>
      <div className="story-timeline" id="timeline">
        <svg className="tl-line" viewBox="0 0 1200 30" preserveAspectRatio="none" aria-hidden="true">
          <path
            id="tlPath"
            pathLength="1"
            d="M20 16 C 200 8 400 22 600 14 C 800 6 1000 20 1190 14"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <ol className="chapters" style={{ "--n": HISTORY.length } as CSSProperties}>
          {HISTORY.map((chapter, index) => (
            <li key={index} className={cn("chap", chapter.open && "open")}>
              <span className="dot" aria-hidden="true">
                {ROMAN[index] ?? index + 1}
              </span>
              <small>
                {pick(HOME_COPY.about.chapter, locale)} {ROMAN[index] ?? index + 1}
                {chapter.when && ` · ${chapter.when}`}
              </small>
              <h4>{pick(chapter.title, locale)}</h4>
              <p>{pick(chapter.text, locale)}</p>
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}

function OrgNode({ member, head }: { member: OrgMember; head?: boolean }) {
  const { locale } = useI18n();
  const role = pick(member.role, locale);
  const initials = member.name ? initialsOf(member.name) : "?";
  const content = (
    <>
      <span className="av">
        {member.avatar ? (
          <img src={member.avatar} alt="" loading="lazy" referrerPolicy="no-referrer" />
        ) : head ? (
          // Le fondateur porte le logo du Cercle (blanc sur le disque d'encre ; inversé en sombre, cf. .on-ink).
          <img className="on-ink" src={LOGO_WHITE} alt="" loading="lazy" />
        ) : (
          initials
        )}
      </span>
      <b>{member.name ?? role}</b>
      <small>{member.name ? role : pick(HOME_COPY.about.vacant, locale)}</small>
    </>
  );
  return member.vacant ? (
    <Link to="/recrutement" className="node open">
      {content}
    </Link>
  ) : (
    <div className="node">{content}</div>
  );
}

/** Connecteurs de l'organigramme : de la tête (milieu) vers le centre de chaque pôle, tracés dans le repère du kit (1200 × 120). */
function orgPaths(count: number): string[] {
  const centre = 600;
  const paths = [`M${centre} 0 C ${centre - 2} 40 ${centre + 2} 60 ${centre} 60`];
  for (let index = 0; index < count; index++) {
    const x = Math.round(((index + 0.5) / count) * 1200);
    paths.push(
      x === centre
        ? `M${centre} 60 C ${centre} 80 ${centre - 2} 100 ${centre} 120`
        : `M${centre} 60 C ${Math.round(centre + (x - centre) * 0.4)} 58 ${Math.round(centre + (x - centre) * 0.75)} 62 ${x} 60 C ${x - 4} 80 ${x + 2} 100 ${x} 120`,
    );
  }
  return paths;
}

function Org() {
  const { locale } = useI18n();
  const branches: OrgBranch[] = ORG_BRANCHES.filter((branch) => branch.members.length > 0);
  return (
    <>
      <h3 className="sub-h">{pick(HOME_COPY.about.org, locale)}</h3>
      <div className="org" id="org">
        <div className="org-top">
          <OrgNode member={ORG_HEAD} head />
        </div>
        <svg className="org-svg" viewBox="0 0 1200 120" preserveAspectRatio="none" aria-hidden="true">
          {orgPaths(branches.length).map((d, index) => (
            <path key={index} pathLength="1" d={d} vectorEffect="non-scaling-stroke" />
          ))}
        </svg>
        <div className="org-cols" style={{ "--cols": branches.length } as CSSProperties}>
          {branches.map((branch, index) => (
            <div key={index} className="org-col">
              <h4>{pick(branch.title, locale).toUpperCase()}</h4>
              <div className="row">
                {branch.members.map((member, i) => (
                  <OrgNode key={i} member={member} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

export function AboutSection({ num }: { num: string }) {
  const { locale } = useI18n();
  return (
    <section className="sect structure" aria-labelledby="home-structure">
      <img className="kanji-bg ink" src="/img/logo.webp" alt="" loading="lazy" />
      <div className="wrap">
        <SectionHead num={num} id="home-structure" title={pick(HOME_COPY.about.title, locale)} />
        <Figures />
        <History />
        <Org />
      </div>
    </section>
  );
}
