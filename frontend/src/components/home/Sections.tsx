import { useRef } from "react";
import { Link } from "react-router-dom";
import { SectionHead } from "@/components/da/SectionHead";
import { PlayerPodium, TeamPod } from "@/components/ladder/Podiums";
import { accountName, useAccountTrigger } from "@/components/ladder/useAccountTrigger";
import { JoinBanner, TeamBanner } from "@/components/teams/TeamBanner";
import { PartnerLogo } from "@/components/partners/PartnerCards";
import { useI18n } from "@/contexts/AppProviders";
import { HOME_COPY, pick } from "@/data/about";
import type { Partner } from "@/data/partners";
import { rankLabel } from "@/data/riot";
import { ROLE_KEYS } from "@/data/recruitment";
import { useLadder, useTeamStandings } from "@/hooks/useLadder";
import { useTeams } from "@/hooks/useTeams";
import { barWidth, ladderScore } from "@/lib/ladderScore";
import { RM } from "@/lib/motion";
import { playerCount } from "@/lib/teamStatus";

/** Nombre de logos de partenaires sur l'accueil ; le reste est sur la page Partenaires. */
const HOME_PARTNERS = 6;
/** Places 4 et suivantes montrées en barres, sous les podiums. */
const BARS = 5;
/** Largeur d'une bannière + son espacement, pour les flèches de la rangée. */
const BANNER_STEP = 260;

/** Les équipes du Cercle en bannières (rangée défilante) : chacune mène à sa fiche. */
export function TeamsSection() {
  const { locale, t } = useI18n();
  const { teams } = useTeams();
  const row = useRef<HTMLDivElement>(null);
  if (!teams || teams.length === 0) return null;
  const players = teams.reduce((sum, team) => sum + playerCount(team), 0);
  const scroll = (direction: number) =>
    row.current?.scrollBy({ left: direction * BANNER_STEP, behavior: RM ? "auto" : "smooth" });
  return (
    <section className="sect wrap" aria-labelledby="home-teams">
      <SectionHead
        num="01"
        id="home-teams"
        title={pick(HOME_COPY.teams.title, locale)}
        to="/equipes"
        linkLabel={t.da.viewAll}
      />
      <div className="rowhint">
        <span>
          {teams.length} {pick(HOME_COPY.teams.count, locale)}
          {players > 0 && ` · ${players} ${pick(HOME_COPY.figures.players, locale).toLowerCase()}`} ·{" "}
          {pick(HOME_COPY.teamsRow.tail, locale)}
        </span>
        <span className="rowhint-btns">
          <button type="button" aria-label={pick(HOME_COPY.teamsRow.previous, locale)} onClick={() => scroll(-1)}>
            ←
          </button>
          <button type="button" aria-label={pick(HOME_COPY.teamsRow.next, locale)} onClick={() => scroll(1)}>
            →
          </button>
        </span>
      </div>
      <div className="bnrow" ref={row}>
        {teams.map((team) => (
          <TeamBanner key={team.id} team={team} />
        ))}
        <JoinBanner />
      </div>
    </section>
  );
}

/**
 * Aperçu du classement : équipe n°1, podium des joueurs et barres des places suivantes, lus en base (mêmes données
 * que la page Classement). Rien à montrer (API injoignable, aucun compte) : la section disparaît.
 */
export function LadderSection() {
  const { t, locale } = useI18n();
  const { accounts, error, loading } = useLadder();
  const { standings } = useTeamStandings();
  const props = useAccountTrigger();
  if (error || (!loading && (!accounts || accounts.length === 0))) return null;

  const copy = HOME_COPY.ladder;
  const inGame = accounts?.filter((account) => account.is_in_game).length ?? 0;
  const leader = standings?.find((team) => team.ranked_player_count > 0) ?? null;
  const bars = accounts?.slice(3, 3 + BARS) ?? [];
  const topScore = accounts?.[0] ? ladderScore(accounts[0]) : 0;

  return (
    <section className="sect rank" aria-labelledby="home-ladder">
      <div className="wrap">
        <SectionHead num="02" id="home-ladder" title={t.sections.ladder} to="/classement" linkLabel={t.da.viewAll} />
        {inGame > 0 && (
          <Link to="/classement" className="live-chip">
            <i aria-hidden="true" />
            {inGame} {pick(copy.inGame, locale)}
          </Link>
        )}
        {loading || !accounts ? (
          <div className="skeleton-block" role="status" aria-label={t.loading} />
        ) : (
          <>
            <div className={leader ? "rk-grid" : "rk-grid single"}>
              {leader && (
                <div>
                  <p className="rk-label">{pick(copy.teamPodium, locale)}</p>
                  <TeamPod team={leader} />
                </div>
              )}
              <div>
                <p className="rk-label">{pick(copy.playerPodium, locale)}</p>
                <PlayerPodium accounts={accounts} />
              </div>
            </div>
            {bars.length > 0 && (
              <div className="bars">
                {bars.map((account, index) => {
                  const rank = rankLabel(account, t.teams.tiers);
                  return (
                    <div key={account.id} className="bar" {...props(account)}>
                      <span className="r">{index + 4}</span>
                      <span className="n">
                        {accountName(account)}
                        <small>{rank ?? t.teams.unranked}</small>
                      </span>
                      <span className="track" aria-hidden="true">
                        <span className="fill" style={{ width: barWidth(ladderScore(account), topScore) }} />
                      </span>
                      <span className="lp">
                        <span className="count" data-to={account.league_points}>
                          {account.league_points}
                        </span>{" "}
                        {t.lp}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

/** Bande de recrutement : la bannière sombre, ses rôles en puces et la bande défilante. */
export function RecruitBand({ num }: { num: string }) {
  const { t, locale } = useI18n();
  const copy = HOME_COPY.recruit;
  const roles = ROLE_KEYS.filter((key) => key !== "other");
  const labels = roles.map((key) => t.recruitment.roles[key].label);
  return (
    <section className="recruit" aria-labelledby="home-recruit">
      <img className="ly" src="/img/dark1.webp" alt="" loading="lazy" />
      <img className="ly" src="/img/dark2.webp" alt="" loading="lazy" />
      <div className="wrap grid2">
        <div>
          <span className="snum">{num}</span>
          <p className="eyebrow">{pick(copy.eyebrow, locale)}</p>
          <h2 id="home-recruit">
            {pick(copy.titleTop, locale)}
            <br />
            {pick(copy.titleBottom, locale)}
          </h2>
        </div>
        <div className="recruit-side">
          <p>{t.recruitmentCopy}</p>
          <div className="rchips">
            {roles.map((key, index) => (
              <Link key={key} to={`/recrutement?role=${key}`}>
                {labels[index]}
              </Link>
            ))}
          </div>
          <Link className="btn btn-light" to="/recrutement">
            {t.apply}
          </Link>
        </div>
      </div>
      <div className="marquee" aria-hidden="true">
        <div className="row">
          {/* Deux fois la liste : la bande défile de 50 % et boucle sans saut. */}
          {[...labels, ...labels].map((label, index) => (
            <span key={index}>{label}</span>
          ))}
        </div>
      </div>
    </section>
  );
}

/** Logos des partenaires, en bande. Aucun partenaire publié (ou API injoignable) : la section disparaît. */
export function PartnersStrip({ partners, num }: { partners: Partner[]; num: string }) {
  const { t, locale } = useI18n();
  const shown = partners.slice(0, HOME_PARTNERS);
  if (shown.length === 0) return null;
  return (
    <section className="sect partners-strip wrap" aria-labelledby="home-partners">
      <SectionHead
        num={num}
        id="home-partners"
        title={pick(HOME_COPY.partnersStrip.title, locale)}
        to="/partenaires"
        linkLabel={t.da.viewAll}
      />
      <ul className="plogos real" aria-label={t.partnerLabel}>
        {shown.map((partner) => {
          const logo = <PartnerLogo partner={partner} wordmarkClassName="text-xl" />;
          return (
            <li key={partner.id}>
              {partner.url ? (
                <a
                  className="partner-plate pl"
                  href={partner.url}
                  target="_blank"
                  rel="noopener sponsored"
                  aria-label={`${partner.name} — ${t.external}`}
                >
                  {logo}
                </a>
              ) : (
                <div className="partner-plate pl" role="img" aria-label={partner.name}>
                  {logo}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
