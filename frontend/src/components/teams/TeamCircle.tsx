import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { useI18n } from "@/contexts/AppProviders";
import { honours, latestMilestone, localizedMilestone, localizedTeam, placeLabel, type Team } from "@/data/teams";
import { initialsOf } from "@/lib/format";
import { cn } from "@/lib/utils";

/*
  « Le Cercle » : les équipes sont posées sur un même anneau, toutes à la même
  distance du centre — aucune n'est au-dessus d'une autre. Survoler (ou
  atteindre au clavier) un médaillon affiche l'équipe au centre de l'anneau ;
  cliquer ouvre sa fiche.

  Sous 640 px, l'anneau laisse la place à une liste (cf. TeamStrip) : un cercle
  de 320 px de large ne se survole pas au doigt.
*/

/** Position d'un médaillon sur l'anneau, en pourcentage du conteneur carré. */
function seatStyle(index: number, total: number) {
  const angle = (index / Math.max(total, 1)) * 2 * Math.PI - Math.PI / 2; // la première équipe en haut
  // 40 % du côté : de quoi loger huit équipes sans que deux médaillons se touchent.
  const radius = 40;
  return {
    left: `${50 + radius * Math.cos(angle)}%`,
    top: `${50 + radius * Math.sin(angle)}%`,
  };
}

function TeamMark({ team, className }: { team: Team; className?: string }) {
  const [failed, setFailed] = useState(false);
  const src = team.logo_url && !failed ? team.logo_url : null;
  return (
    <span className={cn("team-mark", className)}>
      {src ? (
        <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      ) : (
        <span className="font-display">{initialsOf(team.name)}</span>
      )}
    </span>
  );
}

/** Une ligne d'identité : division, effectif, dernier fait marquant. */
function TeamFacts({ team, className }: { team: Team; className?: string }) {
  const { t, locale } = useI18n();
  const last = latestMilestone(team.milestones);
  const podium = honours(team.milestones)[0];
  const count = team.players.length;
  const parts = [
    team.division,
    count === 1 ? t.teams.onePlayer : count > 0 ? t.teams.playerCount.replace("%s", String(count)) : null,
    podium ? `${placeLabel(podium, locale)} · ${podium.competition ?? localizedMilestone(podium, locale).title}` : null,
    !podium && last ? localizedMilestone(last, locale).title : null,
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return <p className={cn("text-xs text-muted-foreground", className)}>{parts.join(" · ")}</p>;
}

/** Ce qui s'affiche au centre de l'anneau : la marque du Cercle, ou l'équipe visée. */
function CircleCenter({ team }: { team: Team | null }) {
  const { t, locale } = useI18n();
  if (!team)
    return (
      <div className="team-circle-center" aria-hidden="true">
        <p className="font-display text-2xl leading-none sm:text-3xl">LE CERCLE</p>
        <p className="mt-3 max-w-[16rem] text-xs text-muted-foreground">{t.teams.circleHint}</p>
      </div>
    );
  const { tagline } = localizedTeam(team, locale);
  return (
    <div className="team-circle-center" aria-hidden="true">
      <TeamMark team={team} className="team-mark-lg" />
      <p className="mt-3 font-display text-2xl leading-none sm:text-3xl">{team.name}</p>
      {tagline && <p className="mt-2 max-w-[17rem] font-brush text-sm text-muted-foreground">{tagline}</p>}
      <TeamFacts team={team} className="mt-3" />
      <span className="mt-4 inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-[.14em] text-primary">
        {t.teams.viewTeam}
        <ArrowUpRight className="size-3.5" />
      </span>
    </div>
  );
}

export function TeamCircle({ teams }: { teams: Team[] }) {
  const { t } = useI18n();
  const [active, setActive] = useState<string | null>(null);
  const current = teams.find((team) => team.id === active) ?? null;

  return (
    <div className="team-circle" onMouseLeave={() => setActive(null)}>
      {/* Anneau ouvert (ensō) : décoratif, il ne porte aucune information. */}
      <svg aria-hidden="true" viewBox="0 0 400 400" className="team-circle-ring">
        <circle
          cx="200"
          cy="200"
          r="152"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray="920 35"
          transform="rotate(-28 200 200)"
        />
      </svg>

      <CircleCenter team={current} />

      <ul className="contents">
        {teams.map((team, index) => (
          <li key={team.id} className="team-seat" style={seatStyle(index, teams.length)}>
            <Link
              to={`/equipes/${team.slug}`}
              data-active={team.id === active}
              onMouseEnter={() => setActive(team.id)}
              onFocus={() => setActive(team.id)}
              onBlur={() => setActive((id) => (id === team.id ? null : id))}
              className="team-seat-link"
            >
              <TeamMark team={team} />
              <span className="team-seat-name font-display">{team.name}</span>
              {/* Le centre de l'anneau est décoratif : l'essentiel est dit ici. */}
              <span className="sr-only">
                {" — "}
                {[team.division, t.teams.playerCount.replace("%s", String(team.players.length))]
                  .filter(Boolean)
                  .join(", ")}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Repli tactile de l'anneau : les mêmes équipes, en liste. */
export function TeamStrip({ teams }: { teams: Team[] }) {
  const { locale } = useI18n();
  return (
    <ul className="space-y-3">
      {teams.map((team) => {
        const { tagline } = localizedTeam(team, locale);
        return (
          <li key={team.id}>
            <Link to={`/equipes/${team.slug}`} className="team-strip-item">
              <TeamMark team={team} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-display text-xl">{team.name}</span>
                {tagline && <span className="mt-0.5 block truncate font-brush text-xs text-muted-foreground">{tagline}</span>}
                <TeamFacts team={team} className="mt-1" />
              </span>
              <ArrowUpRight className="size-4 shrink-0 text-primary" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
