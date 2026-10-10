import { Megaphone, Shirt, UserSearch, Users, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { LOGO_WHITE } from "@/components/brand/Logo";
import { SectionHead } from "@/components/da/SectionHead";
import { useFiche } from "@/components/fiche/useFiche";
import { useI18n } from "@/contexts/AppProviders";
import { HISTORY, HOME_COPY, ORG_BRANCHES, ORG_HEADS, pick, type OrgBranch, type OrgIcon, type OrgMember } from "@/data/about";
import { listPlayersByDiscord, mainAccount, type Player } from "@/data/teams";
import { useAsync } from "@/hooks/useAsync";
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

/** Fiches joueur des personnes de l'organigramme, par identifiant Discord (celles qui n'en ont pas sont absentes). */
type OrgPlayers = Map<string, Player>;

const ORG_DISCORD_IDS = [...ORG_HEADS, ...ORG_BRANCHES.flatMap((branch) => branch.members)]
  .map((member) => member.discordId)
  .filter((id): id is string => !!id);

function useOrgPlayers(): OrgPlayers {
  const { data } = useAsync(
    () => (ORG_DISCORD_IDS.length > 0 ? listPlayersByDiscord(ORG_DISCORD_IDS) : Promise.resolve([])),
    [],
  );
  return useMemo(() => new Map((data ?? []).map((entry) => [entry.discord_id, entry.player])), [data]);
}

/** Une personne : photo de sa fiche joueur si elle en a une (et un clic qui ouvre la fiche), sinon ses initiales. */
function OrgNode({ member, players, head }: { member: OrgMember; players: OrgPlayers; head?: boolean }) {
  const { locale } = useI18n();
  const { openPlayer } = useFiche();
  const player = member.discordId ? players.get(member.discordId) : undefined;
  const photo = player ? (player.avatar_url ?? mainAccount(player)?.profile_icon_url ?? null) : null;
  const content = (
    <>
      <span className="av">
        {photo ? (
          <img className="photo" src={photo} alt="" loading="lazy" referrerPolicy="no-referrer" />
        ) : head ? (
          // Le fondateur porte le logo du Cercle (blanc sur le disque d'encre ; inversé en sombre, cf. .on-ink).
          <img className="on-ink" src={LOGO_WHITE} alt="" loading="lazy" />
        ) : (
          initialsOf(member.name)
        )}
      </span>
      <b>{member.name}</b>
      <small>{pick(member.role, locale)}</small>
    </>
  );
  return player ? (
    <button
      type="button"
      className={cn("node link", member.lead && "lead")}
      onClick={() => openPlayer(player.handle, { player, team: null })}
      aria-label={`${member.name} : ${pick(HOME_COPY.about.openSheet, locale)}`}
    >
      {content}
    </button>
  ) : (
    <div className={cn("node", member.lead && "lead")}>{content}</div>
  );
}

/** Pictogramme de chaque pôle (clé `icon` de data/about.ts). */
const ORG_ICON_COMPONENTS: Record<OrgIcon, LucideIcon> = {
  recruitment: UserSearch,
  management: Users,
  community: Megaphone,
  style: Shirt,
};

/** Rayon de l'orbite des pôles, en % de la largeur du cercle (le repère du SVG est 100 × 100). */
const ORBIT = 40;

/** Position du pôle `index` sur l'orbite : le premier en haut, les autres répartis à égale distance. */
function orbitPoint(index: number, count: number): { x: number; y: number } {
  const angle = -Math.PI / 2 + (index / count) * 2 * Math.PI;
  return { x: +(50 + ORBIT * Math.cos(angle)).toFixed(2), y: +(50 + ORBIT * Math.sin(angle)).toFixed(2) };
}

/** Détail du pôle actif : son responsable d'abord, puis son équipe. */
function OrgDetail({ branch, players }: { branch: OrgBranch; players: OrgPlayers }) {
  const { locale } = useI18n();
  const leads = branch.members.filter((member) => member.lead);
  const others = branch.members.filter((member) => !member.lead);
  return (
    <div className="orb-detail" id="orb-detail" aria-live="polite">
      <small>{pick(HOME_COPY.about.pole, locale)}</small>
      <h4>{pick(branch.title, locale)}</h4>
      {[leads, others].map(
        (group, row) =>
          group.length > 0 && (
            <div key={row} className="orb-members">
              {group.map((member, index) => (
                <OrgNode key={index} member={member} players={players} />
              ))}
            </div>
          ),
      )}
    </div>
  );
}

/**
 * L'organigramme en cercle : la direction au centre, un disque par pôle en orbite, reliés par des rayons.
 * Passer sur un pôle (ou le toucher, ou le sélectionner au clavier) affiche son équipe à côté.
 */
function Org() {
  const { locale } = useI18n();
  const players = useOrgPlayers();
  const [active, setActive] = useState(0);
  const branches = ORG_BRANCHES.filter((branch) => branch.members.length > 0);
  if (branches.length === 0) return null;
  const points = branches.map((_, index) => orbitPoint(index, branches.length));
  return (
    <>
      <h3 className="sub-h">{pick(HOME_COPY.about.org, locale)}</h3>
      <div className="org" id="org">
        <div className="orb">
          <svg className="orb-svg" viewBox="0 0 100 100" aria-hidden="true">
            <circle className="ring" cx="50" cy="50" r={ORBIT} vectorEffect="non-scaling-stroke" />
            {points.map((point, index) => (
              <path
                key={index}
                className={cn("spoke", active === index && "on")}
                pathLength="1"
                d={`M50 50 L${point.x} ${point.y}`}
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>
          <div className="orb-core">
            <small>{pick(HOME_COPY.about.direction, locale)}</small>
            <div className="orb-heads">
              {ORG_HEADS.map((member, index) => (
                <OrgNode key={index} member={member} players={players} head={index === 0} />
              ))}
            </div>
          </div>
          {branches.map((branch, index) => {
            const Icon = ORG_ICON_COMPONENTS[branch.icon];
            const title = pick(branch.title, locale);
            return (
              <button
                key={index}
                type="button"
                className={cn("orb-pole", active === index && "on")}
                style={{ "--x": points[index].x, "--y": points[index].y } as CSSProperties}
                aria-pressed={active === index}
                aria-controls="orb-detail"
                aria-label={title}
                onMouseEnter={() => setActive(index)}
                onFocus={() => setActive(index)}
                onClick={() => setActive(index)}
              >
                <Icon aria-hidden="true" strokeWidth={1.6} />
                <span>{title}</span>
              </button>
            );
          })}
        </div>
        <OrgDetail branch={branches[Math.min(active, branches.length - 1)]} players={players} />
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
