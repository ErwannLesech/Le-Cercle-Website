import { useCallback, useEffect, useMemo, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { ChevronLeft, ChevronRight, Copy, Eraser, History, Lock, RotateCcw, Save, X } from "lucide-react";
import { useToast } from "@/components/feedback/Toast";
import { ApiError } from "@/data/http";
import { copyWeek, fetchAvailability, saveWeek, type AgendaSession, type AgendaSlot, type AvailabilityData } from "@/data/coaching";
import { addDays, formatDateTime, hhmm, isoDay, parseDay } from "@/lib/coachingTime";
import { cn } from "@/lib/utils";

/*
  Agenda du coach, semaine par semaine (06:00 à 24:00, demi-heures, heure locale du coach).
  - Chaque semaine se prépare à part : flèches, ou bandeau des semaines à venir.
  - Cliquer-glisser trace un rectangle (plusieurs jours d'un coup) : il ouvre si la première
    demi-heure était fermée, ferme sinon. Les jours passés ne se modifient plus.
  - « Reprendre la semaine précédente » et « Copier vers… » (une semaine type, à la demande).
  - Les séances confirmées à venir sont verrouillées : impossible de fermer sous elles.
  - Enregistrement explicite, avec le résumé des changements jour par jour.
  - Clavier : flèches pour se déplacer, Espace ou Entrée pour basculer une demi-heure.
*/

const DAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const FIRST_MINUTE = 6 * 60;
const LAST_MINUTE = 24 * 60;
const ROWS = (LAST_MINUTE - FIRST_MINUTE) / 30; // 36 demi-heures
const HOURS = Array.from({ length: (LAST_MINUTE - FIRST_MINUTE) / 60 }, (_, i) => FIRST_MINUTE + i * 60);
const WEEKS_AHEAD = 52;
const STRIP_WEEKS = 8;
const COPY_CHOICES = 12;

type Grid = boolean[][];
type Cell = { d: number; i: number };

const emptyGrid = (): Grid => Array.from({ length: 7 }, () => Array<boolean>(ROWS).fill(false));
const minuteOf = (i: number) => FIRST_MINUTE + i * 30;
const clampRow = (i: number) => Math.min(ROWS - 1, Math.max(0, i));

function runs(column: boolean[]): [number, number][] {
  const result: [number, number][] = [];
  let start = -1;
  column.forEach((open, i) => {
    if (open && start < 0) start = i;
    if (!open && start >= 0) {
      result.push([start, i]);
      start = -1;
    }
  });
  if (start >= 0) result.push([start, column.length]);
  return result;
}

function toGrid(slots: AgendaSlot[], days: string[]): Grid {
  const grid = emptyGrid();
  for (const slot of slots) {
    const d = days.indexOf(slot.date_local);
    if (d < 0) continue;
    for (let m = Math.max(slot.start_local, FIRST_MINUTE); m < Math.min(slot.end_local, LAST_MINUTE); m += 30) grid[d][(m - FIRST_MINUTE) / 30] = true;
  }
  return grid;
}

function toSlots(grid: Grid, days: string[], editable: boolean[]): AgendaSlot[] {
  return grid.flatMap((column, d) =>
    editable[d] ? runs(column).map(([a, b]) => ({ date_local: days[d], start_local: minuteOf(a), end_local: minuteOf(b) })) : [],
  );
}

function hoursLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!minutes) return "0 h";
  return h ? `${h} h${m ? ` ${m}` : ""}` : `${m} min`;
}

/** Position verticale d'un bloc (minutes depuis minuit) dans une colonne 06:00-24:00. */
function blockStyle(start: number, end: number): CSSProperties {
  const from = Math.max(start, FIRST_MINUTE);
  const to = Math.min(end, LAST_MINUTE);
  return {
    top: `${((from - FIRST_MINUTE) / (LAST_MINUTE - FIRST_MINUTE)) * 100}%`,
    height: `${((to - from) / (LAST_MINUTE - FIRST_MINUTE)) * 100}%`,
  };
}

const dayLabel = (iso: string, options: Intl.DateTimeFormatOptions) => parseDay(iso).toLocaleDateString("fr-FR", options);

export function WeekPlanner() {
  const { notify } = useToast();
  const [week, setWeek] = useState<string | null>(null);
  const [data, setData] = useState<AvailabilityData | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [grid, setGrid] = useState<Grid>(emptyGrid);
  const [drag, setDrag] = useState<{ anchor: Cell; current: Cell; open: boolean } | null>(null);
  const [cursor, setCursor] = useState<Cell>({ d: 0, i: 24 });
  const [saving, setSaving] = useState(false);
  const [conflicts, setConflicts] = useState<{ starts_at: string }[] | null>(null);
  const [copyOpen, setCopyOpen] = useState(false);

  useEffect(() => {
    let active = true;
    setError(false);
    fetchAvailability(week ?? undefined).then(
      (result) => active && setData(result),
      () => active && setError(true),
    );
    return () => {
      active = false;
    };
  }, [week, attempt]);

  const days = useMemo(() => (data ? Array.from({ length: 7 }, (_, d) => isoDay(addDays(parseDay(data.week), d))) : []), [data]);
  const editable = useMemo(() => days.map((day) => !!data && day >= data.today), [days, data]);
  const original = useMemo(() => (data ? toGrid(data.slots, days) : emptyGrid()), [data, days]);
  const sessionsByDay = useMemo(() => days.map((day) => (data?.sessions ?? []).filter((s) => s.date_local === day)), [days, data]);
  const locks = useMemo(() => {
    const result = emptyGrid();
    sessionsByDay.forEach((sessions, d) => {
      for (const s of sessions.filter((x) => x.locked))
        for (let m = Math.max(s.start_local, FIRST_MINUTE); m < Math.min(s.end_local, LAST_MINUTE); m += 30) result[d][Math.floor((m - FIRST_MINUTE) / 30)] = true;
    });
    return result;
  }, [sessionsByDay]);

  useEffect(() => {
    setGrid(original);
    setConflicts(null);
  }, [original]);

  // Ce qui est affiché : la grille, plus le rectangle en cours de tracé (jours modifiables seulement).
  const shown = useMemo(() => {
    if (!drag) return grid;
    const next = grid.map((column) => [...column]);
    const [d0, d1] = [Math.min(drag.anchor.d, drag.current.d), Math.max(drag.anchor.d, drag.current.d)];
    const [i0, i1] = [Math.min(drag.anchor.i, drag.current.i), Math.max(drag.anchor.i, drag.current.i)];
    for (let d = d0; d <= d1; d += 1) {
      if (!editable[d]) continue;
      for (let i = i0; i <= i1; i += 1) next[d][i] = drag.open || locks[d][i];
    }
    return next;
  }, [grid, drag, locks, editable]);

  const changes = useMemo(
    () =>
      days
        .map((day, d) => ({
          day,
          added: runs(grid[d].map((open, i) => open && !original[d][i])),
          removed: runs(grid[d].map((open, i) => !open && original[d][i])),
        }))
        .filter((item) => item.added.length || item.removed.length),
    [grid, original, days],
  );
  const dirty = changes.length > 0;
  const totalMinutes = shown.reduce((sum, column) => sum + column.filter(Boolean).length * 30, 0);

  const goTo = useCallback(
    (target: string) => {
      if (dirty && !window.confirm("Des changements ne sont pas enregistrés. Changer de semaine quand même ?")) return;
      setCopyOpen(false);
      setWeek(target);
    },
    [dirty],
  );

  const cellFromPoint = (x: number, y: number): Cell | null => {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const column = el?.closest<HTMLElement>("[data-day]");
    if (!column) return null;
    const rect = column.getBoundingClientRect();
    return { d: Number(column.dataset.day), i: clampRow(Math.floor(((y - rect.top) / rect.height) * ROWS)) };
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const cell = cellFromPoint(event.clientX, event.clientY);
    if (!cell || event.button > 0 || !editable[cell.d]) return;
    // Au doigt, le navigateur capture le pointeur sur le premier élément : on le libère pour suivre le tracé.
    (event.target as Element).releasePointerCapture?.(event.pointerId);
    event.preventDefault();
    setCursor(cell);
    setDrag({ anchor: cell, current: cell, open: !grid[cell.d][cell.i] });
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const cell = cellFromPoint(event.clientX, event.clientY);
    if (cell && (cell.d !== drag.current.d || cell.i !== drag.current.i)) setDrag({ ...drag, current: cell });
  };
  const endDrag = () => {
    if (!drag) return;
    setGrid(shown);
    setDrag(null);
  };

  const toggle = (cell: Cell) => {
    if (!editable[cell.d]) return;
    setGrid((current) => {
      const next = current.map((column) => [...column]);
      const open = !next[cell.d][cell.i];
      if (!open && locks[cell.d][cell.i]) return current;
      next[cell.d][cell.i] = open;
      return next;
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, [number, number]> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
    if (moves[event.key]) {
      event.preventDefault();
      const [dd, di] = moves[event.key];
      setCursor((c) => ({ d: Math.min(6, Math.max(0, c.d + dd)), i: clampRow(c.i + di) }));
    } else if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      toggle(cursor);
    }
  };

  const clearWeek = () => setGrid((current) => current.map((column, d) => (editable[d] ? locks[d].map((x) => x) : column)));

  const reusePrevious = async () => {
    if (!data) return;
    try {
      const previous = await fetchAvailability(isoDay(addDays(parseDay(data.week), -7)));
      const previousDays = Array.from({ length: 7 }, (_, d) => isoDay(addDays(parseDay(previous.week), d)));
      const pattern = toGrid(previous.slots, previousDays);
      setGrid((current) => current.map((column, d) => (editable[d] ? pattern[d].map((open, i) => open || locks[d][i]) : column)));
      notify("Semaine précédente reprise : vérifie puis enregistre.");
    } catch {
      notify("Impossible de lire la semaine précédente.", "error");
    }
  };

  const save = async () => {
    if (!data) return;
    setSaving(true);
    setConflicts(null);
    try {
      setData(await saveWeek(data.week, toSlots(grid, days, editable)));
      notify("Semaine enregistrée.");
    } catch (failure) {
      if (failure instanceof ApiError && Array.isArray(failure.details)) setConflicts(failure.details as { starts_at: string }[]);
      notify(failure instanceof Error ? failure.message : "Enregistrement impossible.", "error");
    } finally {
      setSaving(false);
    }
  };

  if (error && !data)
    return (
      <div className="co-alert" role="alert">
        <div>
          Impossible de charger ton agenda.{" "}
          <button type="button" className="co-btn-sm" onClick={() => setAttempt((n) => n + 1)}>
            Réessayer
          </button>
        </div>
      </div>
    );
  if (!data) return <div className="skeleton-block ag-skeleton" role="status" aria-label="Chargement" />;

  const currentMonday = isoDay(addDays(parseDay(data.today), -((parseDay(data.today).getDay() + 6) % 7)));
  const lastMonday = isoDay(addDays(parseDay(currentMonday), WEEKS_AHEAD * 7));
  const planned = new Map(data.planned_weeks.map((item) => [item.week, item.minutes]));
  const strip = Array.from({ length: STRIP_WEEKS }, (_, n) => isoDay(addDays(parseDay(currentMonday), n * 7)));
  const range = `${dayLabel(days[0], { day: "numeric", month: "long" })} au ${dayLabel(days[6], { day: "numeric", month: "long", year: "numeric" })}`;

  return (
    <div className="cs-panel ag-planner">
      <div className="ag-toolbar">
        <div className="ag-nav">
          <button type="button" className="co-icon-btn" aria-label="Semaine précédente" disabled={data.week <= currentMonday} onClick={() => goTo(isoDay(addDays(parseDay(data.week), -7)))}>
            <ChevronLeft aria-hidden="true" />
          </button>
          <div className="ag-range" aria-live="polite">
            <small>Semaine du</small>
            <b>{range}</b>
          </div>
          <button type="button" className="co-icon-btn" aria-label="Semaine suivante" disabled={data.week >= lastMonday} onClick={() => goTo(isoDay(addDays(parseDay(data.week), 7)))}>
            <ChevronRight aria-hidden="true" />
          </button>
          <button type="button" className="co-today" disabled={data.week === currentMonday} onClick={() => goTo(currentMonday)}>
            Cette semaine
          </button>
        </div>
        <span className="ag-total">
          <b>{hoursLabel(totalMinutes)}</b> ouvertes · fuseau {data.timezone}
        </span>
        <div className="ag-actions">
          <button type="button" className="co-btn-sm" onClick={() => void reusePrevious()} disabled={editable.every((x) => !x)}>
            <History aria-hidden="true" />
            Reprendre la semaine précédente
          </button>
          <button type="button" className="co-btn-sm" onClick={() => setCopyOpen((open) => !open)} aria-expanded={copyOpen} disabled={dirty} title={dirty ? "Enregistre d’abord la semaine" : undefined}>
            <Copy aria-hidden="true" />
            Copier vers…
          </button>
          <button type="button" className="co-btn-sm" onClick={clearWeek}>
            <Eraser aria-hidden="true" />
            Vider
          </button>
          <button type="button" className="co-btn-sm" onClick={() => setGrid(original)} disabled={!dirty}>
            <RotateCcw aria-hidden="true" />
            Annuler
          </button>
          <button type="button" className="co-btn-sm accent" onClick={() => void save()} disabled={!dirty || saving}>
            <Save aria-hidden="true" />
            {saving ? "Enregistrement…" : "Enregistrer"}
          </button>
        </div>
      </div>

      <div className="ag-strip" role="group" aria-label="Semaines à venir">
        {strip.map((monday) => {
          const minutes = planned.get(monday) ?? 0;
          return (
            <button key={monday} type="button" className={cn("ag-week-chip", !minutes && "empty")} aria-pressed={monday === data.week} onClick={() => goTo(monday)}>
              <span>{dayLabel(monday, { day: "numeric", month: "short" })}</span>
              <small>{minutes ? hoursLabel(minutes) : "à préparer"}</small>
            </button>
          );
        })}
      </div>

      {copyOpen && <CopyPanel data={data} planned={planned} onClose={() => setCopyOpen(false)} onDone={setData} />}

      <div
        className="ag ag-edit"
        tabIndex={0}
        role="application"
        aria-label="Agenda de la semaine : flèches pour se déplacer, Espace pour ouvrir ou fermer une demi-heure. À la souris ou au doigt, cliquer-glisser trace un rectangle."
        onKeyDown={onKeyDown}
      >
        <div className="ag-head">
          <div className="corner" aria-hidden="true" />
          {days.map((day, d) => (
            <div key={day} className={cn("dh", day === data.today && "today", !editable[d] && "past")}>
              <span>{DAYS[d].slice(0, 3)}</span>
              <b>{parseDay(day).getDate()}</b>
              <small>{hoursLabel(shown[d].filter(Boolean).length * 30)}</small>
            </div>
          ))}
        </div>
        <div className="ag-body" style={{ "--ag-hours": HOURS.length } as CSSProperties} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endDrag} onPointerCancel={endDrag} onPointerLeave={endDrag}>
          <div className="ag-times" aria-hidden="true">
            {HOURS.map((minute) => (
              <span key={minute} style={blockStyle(minute, minute)}>
                {hhmm(minute)}
              </span>
            ))}
          </div>
          {days.map((day, d) => (
            <DayColumn
              key={day}
              d={d}
              editable={editable[d]}
              shown={shown[d]}
              original={original[d]}
              sessions={sessionsByDay[d]}
              cursor={cursor.d === d ? cursor.i : null}
            />
          ))}
        </div>
      </div>

      <PlannerLegend />

      {dirty && (
        <div className="we-summary" role="status">
          <b>Changements à enregistrer</b>
          <ul>
            {changes.map((item) => (
              <li key={item.day}>
                <b>{dayLabel(item.day, { weekday: "long", day: "numeric" })}</b> :{" "}
                {[
                  ...item.added.map(([a, b]) => `+ ${hhmm(minuteOf(a))}-${hhmm(minuteOf(b))}`),
                  ...item.removed.map(([a, b]) => `- ${hhmm(minuteOf(a))}-${hhmm(minuteOf(b))}`),
                ].join(", ")}
              </li>
            ))}
          </ul>
        </div>
      )}
      {conflicts && conflicts.length > 0 && (
        <div className="co-alert" role="alert">
          <Lock aria-hidden="true" />
          <div>
            <b>Séances confirmées concernées</b>
            {conflicts.map((c) => formatDateTime(c.starts_at, "fr")).join(" · ")}. Annule-les d’abord depuis l’onglet Séances.
          </div>
        </div>
      )}
    </div>
  );
}

function DayColumn({
  d,
  editable,
  shown,
  original,
  sessions,
  cursor,
}: {
  d: number;
  editable: boolean;
  shown: boolean[];
  original: boolean[];
  sessions: AgendaSession[];
  cursor: number | null;
}) {
  const removed = runs(original.map((open, i) => open && !shown[i]));
  return (
    <div className={cn("ag-col", !editable && "past")} data-day={d}>
      {removed.map(([a, b]) => (
        <div key={`r${a}`} className="ag-block removed" style={blockStyle(minuteOf(a), minuteOf(b))} aria-hidden="true" />
      ))}
      {runs(shown).map(([a, b]) => {
        const unsaved = shown.slice(a, b).some((open, k) => open && !original[a + k]);
        return (
          <div
            key={`o${a}`}
            className={cn("ag-block free", unsaved && "unsaved", b - a < 2 && "short")}
            style={blockStyle(minuteOf(a), minuteOf(b))}
            title={`${DAYS[d]} ${hhmm(minuteOf(a))}-${hhmm(minuteOf(b))} : disponible${unsaved ? " (non enregistré)" : ""}`}
          >
            <b>
              {hhmm(minuteOf(a))} - {hhmm(minuteOf(b))}
            </b>
            <small>{hoursLabel((b - a) * 30)}</small>
          </div>
        );
      })}
      {sessions.map((session) => (
        <div
          key={session.booking_id}
          className={cn("ag-block", session.state, session.end_local - session.start_local < 60 && "short")}
          style={blockStyle(session.start_local, session.end_local)}
          title={`${hhmm(session.start_local)}-${hhmm(session.end_local)} : ${session.state === "booked" ? "séance réservée" : "réservation en cours"}`}
        >
          <b>
            {session.locked && <Lock aria-hidden="true" />}
            {session.state === "booked" ? "Séance" : "En cours"}
          </b>
          <small>
            {hhmm(session.start_local)} - {hhmm(session.end_local)}
          </small>
        </div>
      ))}
      {cursor !== null && <div className="ag-cursor" style={blockStyle(minuteOf(cursor), minuteOf(cursor + 1))} aria-hidden="true" />}
    </div>
  );
}

function CopyPanel({
  data,
  planned,
  onClose,
  onDone,
}: {
  data: AvailabilityData;
  planned: Map<string, number>;
  onClose: () => void;
  onDone: (data: AvailabilityData) => void;
}) {
  const { notify } = useToast();
  const choices = useMemo(() => Array.from({ length: COPY_CHOICES }, (_, n) => isoDay(addDays(parseDay(data.week), (n + 1) * 7))), [data.week]);
  const [picked, setPicked] = useState<string[]>([choices[0]]);
  const [busy, setBusy] = useState(false);
  const overwritten = picked.filter((week) => planned.get(week)).length;

  const submit = async () => {
    setBusy(true);
    try {
      const result = await copyWeek(data.week, picked);
      onDone(result);
      notify(result.copied > 1 ? `Semaine copiée sur ${result.copied} semaines.` : "Semaine copiée.");
      onClose();
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "Copie impossible.", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="ag-copy" aria-labelledby="ag-copy-title">
      <header>
        <h3 id="ag-copy-title">Copier cette semaine vers</h3>
        <button type="button" className="co-icon-btn" aria-label="Fermer" onClick={onClose}>
          <X aria-hidden="true" />
        </button>
      </header>
      <div className="ag-copy-quick">
        <button type="button" className="co-btn-sm" onClick={() => setPicked(choices.slice(0, 1))}>
          La semaine suivante
        </button>
        <button type="button" className="co-btn-sm" onClick={() => setPicked(choices.slice(0, 4))}>
          Les 4 suivantes
        </button>
        <button type="button" className="co-btn-sm" onClick={() => setPicked(choices)}>
          Les {COPY_CHOICES} suivantes
        </button>
      </div>
      <div className="ag-copy-weeks">
        {choices.map((monday) => {
          const minutes = planned.get(monday) ?? 0;
          return (
            <label key={monday}>
              <input
                type="checkbox"
                checked={picked.includes(monday)}
                onChange={(e) => setPicked((list) => (e.target.checked ? [...list, monday] : list.filter((x) => x !== monday)))}
              />
              <span>
                {dayLabel(monday, { day: "numeric", month: "short" })}
                <small>{minutes ? `${hoursLabel(minutes)} déjà prévues` : "vide"}</small>
              </span>
            </label>
          );
        })}
      </div>
      <p className="hint">
        Les semaines choisies sont remplacées par celle-ci, jour par jour. Leurs séances confirmées restent en place.
        {overwritten === 1 && " 1 semaine déjà préparée sera écrasée."}
        {overwritten > 1 && ` ${overwritten} semaines déjà préparées seront écrasées.`}
      </p>
      <button type="button" className="co-btn-sm accent" onClick={() => void submit()} disabled={busy || picked.length === 0}>
        <Copy aria-hidden="true" />
        {busy ? "Copie…" : `Copier sur ${picked.length} semaine${picked.length > 1 ? "s" : ""}`}
      </button>
    </section>
  );
}

function PlannerLegend() {
  return (
    <ul className="ag-legend" aria-label="Légende">
      <li>
        <span className="sw free" /> Disponible
      </li>
      <li>
        <span className="sw unsaved" /> Ajouté, pas encore enregistré
      </li>
      <li>
        <span className="sw removed" /> Retiré, pas encore enregistré
      </li>
      <li>
        <span className="sw booked" /> Séance réservée (verrouillée si confirmée)
      </li>
      <li>
        <span className="sw holding" /> Réservation en cours de paiement
      </li>
      <li>
        <span className="sw past" /> Jour passé
      </li>
    </ul>
  );
}
