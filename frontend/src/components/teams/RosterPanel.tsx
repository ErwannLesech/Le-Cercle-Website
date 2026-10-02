import { Link } from "react-router-dom";
import { LOGO_INK, LOGO_WHITE } from "@/components/brand/Logo";
import { useFiche } from "@/components/fiche/useFiche";
import { positionLabel } from "@/components/teams/PlayerMedallion";
import { useI18n } from "@/contexts/AppProviders";
import { rankLabel } from "@/data/riot";
import { lineup, localizedTeam, mainAccount, type Player, type Team } from "@/data/teams";
import { greekLetterOf, inkOn } from "@/lib/teamStyle";
import { divisionOf } from "@/lib/teamFacts";

/*
  Panneau d'effectif d'une équipe (kit : « panneau roster. Postes vides = “À pourvoir →” vers Recrutement »).
  La composition suit les cinq postes de la Faille ; un poste sans titulaire reste visible et mène au recrutement.
  Les autres titulaires, les remplaçants et le staff suivent ; chaque pseudo ouvre la fiche du joueur.
*/

function PlayerRow({ label, player, team }: { label: string; player: Player; team: Team }) {
  const { t } = useI18n();
  const { openPlayer } = useFiche();
  const account = mainAccount(player);
  const rank = account ? rankLabel(account, t.teams.tiers) : null;
  return (
    <li>
      <span>{label}</span>
      <button
        type="button"
        className="rl-name"
        aria-label={t.teams.openPlayer.replace("%s", player.handle)}
        onClick={() => openPlayer(player.handle, { player, team })}
      >
        <b>{player.handle}</b>
        {rank && <small>{rank}</small>}
      </button>
    </li>
  );
}

export function RosterPanel({ team }: { team: Team }) {
  const { t, locale } = useI18n();
  const { tagline, description } = localizedTeam(team, locale);
  const { slots, extras, substitutes, staff } = lineup(team.players);
  const division = divisionOf(team);
  const lightInk = team.color ? inkOn(team.color) !== "#14110f" : true;
  const glyph = greekLetterOf(team.name);
  const position = (key: string) => positionLabel(key, t.teams.positions);

  return (
    <article className={lightInk ? "roster dark" : "roster"} aria-labelledby={`roster-${team.id}`}>
      <div className="vis" style={team.color ? { background: team.color, color: inkOn(team.color) } : undefined}>
        <img className="blot" src="/img/blot_soft.webp" alt="" loading="lazy" />
        {team.logo_url ? (
          <img className="mark" src={team.logo_url} alt="" referrerPolicy="no-referrer" />
        ) : glyph ? (
          <b aria-hidden="true">{glyph}</b>
        ) : (
          <img className="mark" src={lightInk ? LOGO_WHITE : LOGO_INK} alt="" />
        )}
      </div>
      <div className="txt">
        <div className="roster-top">
          <h3 id={`roster-${team.id}`} className="display">
            {team.name}
          </h3>
          {division && <span className="tier">{division}</span>}
        </div>
        {tagline && <p className="roster-tagline">{tagline}</p>}
        {description && <p className="roster-desc">{description}</p>}
        {team.players.length === 0 ? (
          <p className="roster-desc">{t.teams.emptyRoster}</p>
        ) : (
          <ul>
            {slots.map((slot) =>
              slot.players.length === 0 ? (
                <li key={slot.position}>
                  <span>{position(slot.position)}</span>
                  <Link to="/recrutement" className="rl-open">
                    <b>{t.da.openSeat}</b>
                  </Link>
                </li>
              ) : (
                slot.players.map((player) => (
                  <PlayerRow key={player.id} label={position(slot.position)} player={player} team={team} />
                ))
              ),
            )}
            {extras.map((player) => (
              <PlayerRow key={player.id} label={position(player.position)} player={player} team={team} />
            ))}
            {substitutes.map((player) => (
              <PlayerRow key={player.id} label={`${t.da.substituteRole} · ${position(player.position)}`} player={player} team={team} />
            ))}
            {staff.map((player) => (
              <PlayerRow key={player.id} label={position(player.position)} player={player} team={team} />
            ))}
          </ul>
        )}
        <Link to={`/equipes/${team.slug}`} className="roster-more">
          {t.da.fullTeamPage}
        </Link>
      </div>
    </article>
  );
}
