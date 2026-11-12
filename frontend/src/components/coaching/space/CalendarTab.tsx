import { useMemo, useState } from "react";
import { BookingCalendar } from "@/components/coaching/BookingCalendar";
import { WeekPlanner } from "@/components/coaching/WeekPlanner";
import { fetchPreviewCalendar, type Offer } from "@/data/coaching";
import { browserTimeZone } from "@/lib/coachingTime";

type Sub = "plan" | "preview";

export function CalendarTab({ offers }: { offers: Offer[] }) {
  const [sub, setSub] = useState<Sub>("plan");

  return (
    <div className="cs-panel">
      <div className="cs-sub-tabs" role="tablist" aria-label="Calendrier">
        {(
          [
            ["plan", "Mes disponibilités"],
            ["preview", "Aperçu vue élève"],
          ] as [Sub, string][]
        ).map(([key, label]) => (
          <button key={key} type="button" role="tab" className="cs-chip" aria-pressed={sub === key} aria-selected={sub === key} onClick={() => setSub(key)}>
            {label}
          </button>
        ))}
      </div>
      {sub === "plan" && (
        <section className="cs-box" aria-labelledby="ag-title">
          <header>
            <div>
              <h2 id="ag-title">Mes disponibilités</h2>
              <p className="lead">
                Prépare chaque semaine à part : clique-glisse pour ouvrir une plage, clique-glisse sur une plage ouverte pour la fermer, puis enregistre. Pour
                garder le même rythme, copie une semaine vers les suivantes. Les élèves voient les créneaux dans leur propre fuseau.
              </p>
            </div>
          </header>
          <WeekPlanner />
        </section>
      )}
      {sub === "preview" && <Preview offers={offers} />}
    </div>
  );
}

function Preview({ offers }: { offers: Offer[] }) {
  const active = offers.filter((o) => o.active);
  const [offerId, setOfferId] = useState<string | null>(active[0]?.id ?? null);
  const offer = active.find((o) => o.id === offerId) ?? null;
  const load = useMemo(() => (week: string) => fetchPreviewCalendar({ week, offerId, tz: browserTimeZone() }), [offerId]);
  return (
    <section className="cs-box" aria-labelledby="pv-title">
      <header>
        <div>
          <h2 id="pv-title">Aperçu vue élève</h2>
          <p className="lead">Ce que voit un élève qui choisit cette offre (préavis et horizon de réservation appliqués). Survole une plage pour voir la séance qu’un élève peut y caler.</p>
        </div>
        {active.length > 0 && (
          <label className="co-field" style={{ minWidth: 220 }}>
            Offre
            <select value={offerId ?? ""} onChange={(e) => setOfferId(e.target.value)}>
              {active.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.title} ({o.duration_minutes} min)
                </option>
              ))}
            </select>
          </label>
        )}
      </header>
      {active.length === 0 ? (
        <p className="lead">Crée une offre active pour voir les créneaux proposés.</p>
      ) : (
        <BookingCalendar load={load} reloadKey={offerId ?? ""} durationMinutes={offer?.duration_minutes ?? null} selected={null} onSelect={() => undefined} readOnly />
      )}
    </section>
  );
}
