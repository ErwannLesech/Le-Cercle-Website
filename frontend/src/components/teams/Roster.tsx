import { EmptySlot, PlayerMedallion } from "@/components/teams/PlayerMedallion";
import { useI18n } from "@/contexts/AppProviders";
import { lineup, type Player } from "@/data/teams";

/*
  L'effectif d'une équipe, rangé comme sur la Faille : la ligne de composition
  (top, jungle, mid, ADC, support) — tous les postes au même niveau, aucun n'est
  mis en avant —, puis les remplaçants et le staff côte à côte, chacun sur une
  moitié de page : ces deux groupes dépassent rarement trois fiches.

  Un poste sans titulaire garde sa place : on lit la composition d'un coup d'œil,
  même incomplète. Sous 900 px, la ligne devient défilante plutôt que de se
  replier en grille : l'ordre des postes EST l'information.
*/

function RosterGroup({
  title,
  players,
  onOpen,
  className,
}: {
  title: string;
  players: Player[];
  onOpen: (player: Player) => void;
  className?: string;
}) {
  if (players.length === 0) return null;
  return (
    <section className={className}>
      <div className="mb-5 flex items-center gap-3">
        <h3 className="text-[11px] font-semibold uppercase tracking-[.18em] text-muted-foreground">{title}</h3>
        <span className="h-px flex-1 bg-border" />
        <span className="text-xs tabular-nums text-muted-foreground">{players.length}</span>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-8">
        {players.map((player) => (
          <PlayerMedallion key={player.id} player={player} size="sm" onOpen={onOpen} />
        ))}
      </div>
    </section>
  );
}

export function Roster({ players, onOpen }: { players: Player[]; onOpen: (player: Player) => void }) {
  const { t } = useI18n();
  const { slots, extras, substitutes, staff } = lineup(players);
  const hasLine = slots.some((slot) => slot.players.length > 0);

  if (players.length === 0)
    return <p className="border border-border p-10 text-center text-muted-foreground">{t.teams.emptyRoster}</p>;

  return (
    <div>
      {hasLine && (
        <section aria-labelledby="lineup-title">
          <div className="mb-6 flex items-center gap-3">
            <h3 id="lineup-title" className="text-[11px] font-semibold uppercase tracking-[.18em] text-muted-foreground">
              {t.teams.lineupTitle}
            </h3>
            <span className="h-px flex-1 bg-border" />
          </div>
          <div className="roster-line">
            {slots.map((slot) =>
              slot.players.length === 0 ? (
                <div key={slot.position} className="roster-seat" data-position={slot.position}>
                  <EmptySlot position={slot.position} />
                </div>
              ) : (
                slot.players.map((player) => (
                  <div key={player.id} className="roster-seat" data-position={slot.position}>
                    <PlayerMedallion player={player} onOpen={onOpen} />
                  </div>
                ))
              ),
            )}
          </div>
        </section>
      )}

      <RosterGroup title={t.teams.extrasTitle} players={extras} onOpen={onOpen} className="mt-12" />

      {/* Une moitié chacun : seul présent, un groupe garde sa colonne plutôt que de
          s'étaler sur toute la page. */}
      {(substitutes.length > 0 || staff.length > 0) && (
        <div className="mt-12 grid gap-10 md:grid-cols-2">
          <RosterGroup title={t.teams.substitutesTitle} players={substitutes} onOpen={onOpen} />
          <RosterGroup title={t.teams.staffTitle} players={staff} onOpen={onOpen} />
        </div>
      )}
    </div>
  );
}
