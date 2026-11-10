import { useMemo, useState, type FormEvent } from "react";
import { CalendarOff, CalendarPlus, Trash2 } from "lucide-react";
import { BookingCalendar } from "@/components/coaching/BookingCalendar";
import { WeekEditor } from "@/components/coaching/WeekEditor";
import { useToast } from "@/components/feedback/Toast";
import { ApiError } from "@/data/http";
import {
  closePeriod,
  deleteException,
  fetchAvailability,
  fetchPreviewCalendar,
  openSlot,
  type AvailabilityData,
  type Offer,
} from "@/data/coaching";
import { useAsync } from "@/hooks/useAsync";
import { browserTimeZone, formatDateTime, hhmm, isoDay, parseDay } from "@/lib/coachingTime";

type Sub = "week" | "exceptions" | "preview";
const HALF_HOURS = Array.from({ length: 49 }, (_, i) => i * 30);

function TimeSelect({ value, onChange, label, min = 0, max = 1440 }: { value: number; onChange: (v: number) => void; label: string; min?: number; max?: number }) {
  return (
    <label className="co-field">
      {label}
      <select value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {HALF_HOURS.filter((m) => m >= min && m <= max).map((m) => (
          <option key={m} value={m}>
            {hhmm(m)}
          </option>
        ))}
      </select>
    </label>
  );
}

export function CalendarTab({ offers }: { offers: Offer[] }) {
  const { data, error, loading, reload } = useAsync(fetchAvailability, []);
  const [sub, setSub] = useState<Sub>("week");
  const [current, setCurrent] = useState<AvailabilityData | null>(null);
  const availability = current ?? data;

  return (
    <div className="cs-panel">
      <div className="cs-sub-tabs" role="tablist" aria-label="Calendrier">
        {(
          [
            ["week", "Semaine type"],
            ["exceptions", "Exceptions"],
            ["preview", "Aperçu vue élève"],
          ] as [Sub, string][]
        ).map(([key, label]) => (
          <button key={key} type="button" role="tab" className="cs-chip" aria-pressed={sub === key} aria-selected={sub === key} onClick={() => setSub(key)}>
            {label}
          </button>
        ))}
      </div>
      {loading && !availability && <div className="skeleton-block" role="status" aria-label="Chargement" />}
      {error && (
        <div className="co-alert" role="alert">
          <div>
            Impossible de charger ton agenda.{" "}
            <button type="button" className="co-btn-sm" onClick={reload}>
              Réessayer
            </button>
          </div>
        </div>
      )}
      {availability && sub === "week" && (
        <section className="cs-box" aria-labelledby="we-title">
          <header>
            <div>
              <h2 id="we-title">Semaine type</h2>
              <p className="lead">
                Tes disponibilités récurrentes, à l’heure de ton fuseau ({availability.timezone}). Clique-glisse pour ouvrir une plage, clique-glisse sur une
                plage ouverte pour la fermer. Les élèves voient les créneaux dans leur propre fuseau.
              </p>
            </div>
          </header>
          <WeekEditor data={availability} onSaved={setCurrent} />
        </section>
      )}
      {availability && sub === "exceptions" && <Exceptions data={availability} onChange={setCurrent} />}
      {sub === "preview" && <Preview offers={offers} />}
    </div>
  );
}

function Exceptions({ data, onChange }: { data: AvailabilityData; onChange: (data: AvailabilityData) => void }) {
  const { notify } = useToast();
  const today = isoDay(new Date());
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [wholeDays, setWholeDays] = useState(true);
  const [closeStart, setCloseStart] = useState(18 * 60);
  const [closeEnd, setCloseEnd] = useState(22 * 60);
  const [openDate, setOpenDate] = useState(today);
  const [openStart, setOpenStart] = useState(10 * 60);
  const [openEnd, setOpenEnd] = useState(12 * 60);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<AvailabilityData>, done: string) => {
    setBusy(true);
    try {
      onChange(await action());
      notify(done);
    } catch (failure) {
      const extra =
        failure instanceof ApiError && Array.isArray(failure.details)
          ? ` (${(failure.details as { starts_at: string }[]).map((c) => formatDateTime(c.starts_at, "fr")).join(", ")})`
          : "";
      notify((failure instanceof Error ? failure.message : "Action impossible.") + extra, "error");
    } finally {
      setBusy(false);
    }
  };

  const submitClose = (event: FormEvent) => {
    event.preventDefault();
    void run(
      () => closePeriod({ from_date: from, to_date: to < from ? from : to, start_local: wholeDays ? null : closeStart, end_local: wholeDays ? null : closeEnd }),
      "Période fermée.",
    );
  };
  const submitOpen = (event: FormEvent) => {
    event.preventDefault();
    void run(() => openSlot({ date_local: openDate, start_local: openStart, end_local: openEnd }), "Créneau ouvert.");
  };

  const grouped = useMemo(() => {
    const map = new Map<string, AvailabilityData["exceptions"]>();
    for (const item of data.exceptions) map.set(item.date_local, [...(map.get(item.date_local) ?? []), item]);
    return [...map.entries()];
  }, [data.exceptions]);

  return (
    <>
      <div className="cs-two">
        <form className="cs-box" onSubmit={submitClose}>
          <header>
            <div>
              <h2>Fermer une période</h2>
              <p className="lead">Vacances, tournoi, examen : aucun créneau ne sera proposé sur la période.</p>
            </div>
            <CalendarOff aria-hidden="true" />
          </header>
          <div className="cs-two">
            <label className="co-field">
              Du
              <input type="date" value={from} min={today} required onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className="co-field">
              Au
              <input type="date" value={to} min={from} required onChange={(e) => setTo(e.target.value)} />
            </label>
          </div>
          <label className="co-check">
            <input type="checkbox" checked={wholeDays} onChange={(e) => setWholeDays(e.target.checked)} />
            <span>Journées entières</span>
          </label>
          {!wholeDays && (
            <div className="cs-two">
              <TimeSelect label={from === to ? "De" : "Le premier jour, à partir de"} value={closeStart} onChange={setCloseStart} max={1410} />
              <TimeSelect label={from === to ? "À" : "Le dernier jour, jusqu’à"} value={closeEnd} onChange={setCloseEnd} min={30} />
            </div>
          )}
          <button type="submit" className="co-btn-sm accent" disabled={busy}>
            <CalendarOff aria-hidden="true" />
            Fermer
          </button>
        </form>

        <form className="cs-box" onSubmit={submitOpen}>
          <header>
            <div>
              <h2>Ouvrir un créneau</h2>
              <p className="lead">Une disponibilité ponctuelle en dehors de ta semaine type.</p>
            </div>
            <CalendarPlus aria-hidden="true" />
          </header>
          <label className="co-field">
            Date
            <input type="date" value={openDate} min={today} required onChange={(e) => setOpenDate(e.target.value)} />
          </label>
          <div className="cs-two">
            <TimeSelect label="De" value={openStart} onChange={setOpenStart} max={1410} />
            <TimeSelect label="À" value={openEnd} onChange={setOpenEnd} min={openStart + 30} />
          </div>
          <button type="submit" className="co-btn-sm accent" disabled={busy || openEnd <= openStart}>
            <CalendarPlus aria-hidden="true" />
            Ouvrir
          </button>
        </form>
      </div>

      <section className="cs-box" aria-labelledby="ex-list">
        <header>
          <h2 id="ex-list">Exceptions à venir</h2>
        </header>
        {grouped.length === 0 ? (
          <p className="lead">Aucune exception : ta semaine type s’applique telle quelle.</p>
        ) : (
          <div className="cs-list">
            {grouped.map(([day, items]) => (
              <div key={day} className="cs-row">
                <div>
                  <b>{parseDay(day).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}</b>
                  <div className="co-tags" style={{ marginTop: 6 }}>
                    {items.map((item) => (
                      <span key={item.id} className="co-tag" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        {item.kind === "closed" ? "Fermé" : "Ouvert"} {item.start_local === 0 && item.end_local === 1440 ? "toute la journée" : `${hhmm(item.start_local)}-${hhmm(item.end_local)}`}
                        <button
                          type="button"
                          aria-label="Supprimer cette exception"
                          className="inline-flex"
                          onClick={() => void run(() => deleteException(item.id), "Exception supprimée.")}
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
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
          <p className="lead">Ce que voit un élève qui choisit cette offre (préavis et horizon de réservation appliqués). Les points marquent les départs possibles.</p>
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
