import { Fragment, useEffect, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { LOGO_WHITE } from "@/components/brand/Logo";
import { SectionHead } from "@/components/da/SectionHead";
import { useI18n } from "@/contexts/AppProviders";
import { HISTORY, HOME_COPY, ORG_BRANCHES, ORG_HEADS, pick, type OrgBranch, type OrgMember } from "@/data/about";
import { useCreators } from "@/hooks/useCreators";
import { useEvents } from "@/hooks/useEvents";
import { useLadder } from "@/hooks/useLadder";
import { useTeams } from "@/hooks/useTeams";
import { initialsOf } from "@/lib/format";
import { RM } from "@/lib/motion";
import { playerCount } from "@/lib/teamFacts";
import { cn } from "@/lib/utils";

/*
  « La structure » (kit : « 04 La structure (chiffres, frise I–IV, organigramme) »). Ton sobre : des chiffres
  calculés depuis la base (jamais saisis à la main : un chiffre inconnu ou nul n'est pas affiché) et un contenu
  éditorial qui vient de data/about.ts (aucune administration, Option A du CMS).
*/

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

/** Vitesse d'écriture du détail d'un chapitre (ms par caractère). */
const TYPE_MS_PER_CHAR = 18;

function Figures() {
  const { locale } = useI18n();
  const { teams } = useTeams();
  const { events } = useEvents();
  const { creators } = useCreators();
  const { accounts } = useLadder();
  const copy = HOME_COPY.figures;
  const figures = [
    { key: "teams", value: teams?.length, label: pick(copy.teams, locale), hint: pick(copy.teamsHint, locale) },
    {
      key: "players",
      value: teams?.reduce((sum, team) => sum + playerCount(team), 0),
      label: pick(copy.players, locale),
      hint: pick(copy.playersHint, locale),
    },
    { key: "accounts", value: accounts?.length, label: pick(copy.accounts, locale), hint: pick(copy.accountsHint, locale) },
    { key: "events", value: events?.length, label: pick(copy.events, locale), hint: pick(copy.eventsHint, locale) },
    { key: "creators", value: creators?.length, label: pick(copy.creators, locale), hint: pick(copy.creatorsHint, locale) },
  ].filter((figure): figure is { key: string; value: number; label: string; hint: string } => !!figure.value);
  if (figures.length === 0) return null;
  return (
    <dl className="stats" aria-label={pick(copy.label, locale)} style={{ "--n": figures.length } as CSSProperties}>
      {figures.map((figure) => (
        <div key={figure.key} className="stat">
          <dt>{figure.label}</dt>
          <dd>
            <b className="count" data-to={figure.value}>
              {figure.value}
            </b>
          </dd>
          <p>{figure.hint}</p>
        </div>
      ))}
    </dl>
  );
}

/** Écrit `text` caractère par caractère à chaque changement de texte ; en « mouvement réduit », l'affiche d'un bloc. */
function useTypewriter(text: string): string {
  const [count, setCount] = useState(RM ? text.length : 0);
  useEffect(() => {
    if (RM) {
      setCount(text.length);
      return;
    }
    setCount(0);
    const start = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const shown = Math.min(text.length, Math.floor((now - start) / TYPE_MS_PER_CHAR));
      setCount(shown);
      if (shown < text.length) frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [text]);
  return text.slice(0, count);
}

/** Détail du chapitre survolé : le texte s'écrit ; une version complète reste lisible pour les lecteurs d'écran. */
function ChapterDetail({ index }: { index: number | null }) {
  const { locale } = useI18n();
  const chapter = index === null ? undefined : HISTORY[index];
  const full = chapter ? pick(chapter.text, locale) : "";
  const typed = useTypewriter(full);
  return (
    <div className="chap-detail" id="chap-detail" aria-live="polite">
      {chapter ? (
        <>
          <small>
            {pick(HOME_COPY.about.chapter, locale)} {ROMAN[index!] ?? index! + 1}
            {chapter.when && ` · ${chapter.when}`}
          </small>
          <h4>{pick(chapter.title, locale)}</h4>
          <p className="sr">{full}</p>
          <p aria-hidden="true">
            {typed}
            {typed.length < full.length && <span className="caret" />}
          </p>
        </>
      ) : (
        <p className="hint">{pick(HOME_COPY.about.historyHint, locale)}</p>
      )}
    </div>
  );
}

/**
 * La frise d'histoire : un trait droit qui passe par le centre des pastilles et se remplit au scroll ; seuls les
 * titres des chapitres sont visibles, le détail du chapitre survolé (ou touché, ou au focus) s'écrit en dessous,
 * un seul à la fois. Le dernier chapitre reste « ouvert » (pastille en pointillés).
 */
function History() {
  const { locale } = useI18n();
  const [active, setActive] = useState<number | null>(null);
  if (HISTORY.length === 0) return null;
  return (
    <>
      <h3 className="sub-h">{pick(HOME_COPY.about.history, locale)}</h3>
      <div className="story-timeline" id="timeline" style={{ "--n": HISTORY.length } as CSSProperties}>
        <div className="tl-rail" aria-hidden="true">
          <i />
        </div>
        <ol className="chapters">
          {HISTORY.map((chapter, index) => (
            <li key={index} className={cn("chap", chapter.open && "open", active === index && "on")}>
              <button
                type="button"
                className="chap-btn"
                aria-expanded={active === index}
                aria-controls="chap-detail"
                onMouseEnter={() => setActive(index)}
                onFocus={() => setActive(index)}
                onClick={() => setActive(index)}
              >
                <span className="dot" aria-hidden="true">
                  {ROMAN[index] ?? index + 1}
                </span>
                <span className="chap-title">{pick(chapter.title, locale)}</span>
              </button>
            </li>
          ))}
        </ol>
        <ChapterDetail index={active} />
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
    <Link to="/recrutement" className={cn("node open", member.lead && "lead")}>
      {content}
    </Link>
  ) : (
    <div className={cn("node", member.lead && "lead")}>{content}</div>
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
          {ORG_HEADS.map((member, index) => (
            <Fragment key={index}>
              {/* Le lien entre les deux têtes de la direction ; la verticale part de son milieu vers les pôles. */}
              {index > 0 && <span className="org-bond" aria-hidden="true" />}
              <OrgNode member={member} head={index === 0} />
            </Fragment>
          ))}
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

export function AboutSection() {
  const { locale } = useI18n();
  return (
    <section className="sect structure" aria-labelledby="home-structure">
      <img className="kanji-bg ink" src="/img/logo.webp" alt="" loading="lazy" />
      <div className="wrap">
        <SectionHead id="home-structure" title={pick(HOME_COPY.about.title, locale)} />
        <Figures />
        <History />
        <Org />
      </div>
    </section>
  );
}
