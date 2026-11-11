import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Copy, Eraser, Lock, RotateCcw, Save } from "lucide-react";
import { useToast } from "@/components/feedback/Toast";
import { ApiError } from "@/data/http";
import { saveWeekly, type AvailabilityData, type LockedCell, type WeeklySlot } from "@/data/coaching";
import { formatDateTime, hhmm } from "@/lib/coachingTime";
import { cn } from "@/lib/utils";

/*
  Grille d'édition de la semaine type (cahier des charges, section 8.3, « priorité ergonomie ») :
  lundi à dimanche, 06:00 à 24:00, cellules de 30 min, en heure locale du coach.
  - Cliquer-glisser trace un rectangle : il ouvre si la première cellule était fermée, ferme sinon.
  - Les séances confirmées à venir sont verrouillées : impossible de fermer sous elles.
  - « Copier ce jour vers… », « Tout effacer », « Annuler les modifications ».
  - Enregistrement explicite, avec le résumé des changements jour par jour.
  - Clavier : flèches pour se déplacer, Espace ou Entrée pour basculer une cellule.
*/

const DAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const FIRST_MINUTE = 6 * 60;
const ROWS = (24 * 60 - FIRST_MINUTE) / 30; // 36 cellules
type Grid = boolean[][];
type Cell = { d: number; i: number };

const emptyGrid = (): Grid => Array.from({ length: 7 }, () => Array<boolean>(ROWS).fill(false));

function toGrid(slots: WeeklySlot[]): Grid {
  const grid = emptyGrid();
  for (const slot of slots)
    for (let m = Math.max(slot.start_local, FIRST_MINUTE); m < slot.end_local; m += 30) grid[slot.weekday][(m - FIRST_MINUTE) / 30] = true;
  return grid;
}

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

const minuteOf = (i: number) => FIRST_MINUTE + i * 30;

function toSlots(grid: Grid): WeeklySlot[] {
  return grid.flatMap((column, weekday) =>
    runs(column).map(([a, b]) => ({ weekday, start_local: minuteOf(a), end_local: minuteOf(b) })),
  );
}

function lockGrid(locked: LockedCell[]): { grid: Grid; dates: Map<string, string[]> } {
  const grid = emptyGrid();
  const dates = new Map<string, string[]>();
  for (const lock of locked) {
    for (let m = Math.max(lock.start_local, FIRST_MINUTE); m < Math.min(lock.end_local, 1440); m += 30) {
      const i = (m - FIRST_MINUTE) / 30;
      if (!Number.isInteger(i)) continue;
      grid[lock.weekday][i] = true;
      const key = `${lock.weekday}-${i}`;
      dates.set(key, [...(dates.get(key) ?? []), lock.date_local]);
    }
  }
  return { grid, dates };
}

function hoursLabel(count: number): string {
  const minutes = count * 30;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h} h${m ? ` ${m}` : ""}` : `${m} min`;
}

export function WeekEditor({ data, onSaved }: { data: AvailabilityData; onSaved: (data: AvailabilityData) => void }) {
  const { notify } = useToast();
  const original = useMemo(() => toGrid(data.weekly), [data.weekly]);
  const locks = useMemo(() => lockGrid(data.locked), [data.locked]);
  const [grid, setGrid] = useState<Grid>(original);
  const [drag, setDrag] = useState<{ anchor: Cell; current: Cell; open: boolean } | null>(null);
  const [cursor, setCursor] = useState<Cell>({ d: 0, i: 24 });
  const [copyFrom, setCopyFrom] = useState(0);
  const [copyTo, setCopyTo] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);
  const [conflicts, setConflicts] = useState<{ starts_at: string }[] | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => setGrid(original), [original]);

  // Cellules réellement affichées : la grille, plus le rectangle en cours de tracé.
  const shown = useMemo(() => {
    if (!drag) return grid;
    const next = grid.map((column) => [...column]);
    const [d0, d1] = [Math.min(drag.anchor.d, drag.current.d), Math.max(drag.anchor.d, drag.current.d)];
    const [i0, i1] = [Math.min(drag.anchor.i, drag.current.i), Math.max(drag.anchor.i, drag.current.i)];
    for (let d = d0; d <= d1; d += 1)
      for (let i = i0; i <= i1; i += 1) next[d][i] = drag.open || locks.grid[d][i];
    return next;
  }, [grid, drag, locks]);

  const changes = useMemo(
    () =>
      DAYS.map((name, d) => {
        const added = runs(grid[d].map((open, i) => open && !original[d][i]));
        const removed = runs(grid[d].map((open, i) => !open && original[d][i]));
        return { name, added, removed };
      }).filter((day) => day.added.length || day.removed.length),
    [grid, original],
  );
  const dirty = changes.length > 0;
  const totalOpen = grid.reduce((sum, column) => sum + column.filter(Boolean).length, 0);

  const cellFromPoint = (x: number, y: number): Cell | null => {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const cell = el?.closest<HTMLElement>("[data-cell]");
    if (!cell) return null;
    const [d, i] = cell.dataset.cell!.split("-").map(Number);
    return { d, i };
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const cell = cellFromPoint(event.clientX, event.clientY);
    if (!cell || event.button > 0) return;
    // Au doigt, le navigateur capture le pointeur sur la première cellule : on le libère pour suivre le tracé.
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

  const toggle = (cell: Cell) =>
    setGrid((current) => {
      const next = current.map((column) => [...column]);
      const open = !next[cell.d][cell.i];
      if (!open && locks.grid[cell.d][cell.i]) return current;
      next[cell.d][cell.i] = open;
      return next;
    });

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, [number, number]> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
    if (moves[event.key]) {
      event.preventDefault();
      const [dd, di] = moves[event.key];
      setCursor((c) => ({ d: Math.min(6, Math.max(0, c.d + dd)), i: Math.min(ROWS - 1, Math.max(0, c.i + di)) }));
    } else if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      toggle(cursor);
    }
  };

  const copyDay = () => {
    if (!copyTo.length) return;
    setGrid((current) => {
      const next = current.map((column) => [...column]);
      for (const d of copyTo) next[d] = next[d].map((_, i) => current[copyFrom][i] || locks.grid[d][i]);
      return next;
    });
    notify(`${DAYS[copyFrom]} copié vers ${copyTo.map((d) => DAYS[d].toLowerCase()).join(", ")} (pense à enregistrer).`);
    setCopyTo([]);
  };

  const clearAll = () => setGrid(locks.grid.map((column) => [...column]));

  const save = async () => {
    setSaving(true);
    setConflicts(null);
    try {
      const result = await saveWeekly(toSlots(grid));
      onSaved(result);
      notify("Semaine type enregistrée.");
    } catch (failure) {
      if (failure instanceof ApiError && Array.isArray(failure.details)) setConflicts(failure.details as { starts_at: string }[]);
      notify(failure instanceof Error ? failure.message : "Enregistrement impossible.", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="cs-panel">
      <div className="we-toolbar">
        <button type="button" className="co-btn-sm" onClick={clearAll}>
          <Eraser aria-hidden="true" />
          Tout effacer
        </button>
        <button type="button" className="co-btn-sm" onClick={() => setGrid(original)} disabled={!dirty}>
          <RotateCcw aria-hidden="true" />
          Annuler les modifications
        </button>
        <span className="sep" />
        <span className="co-tz">
          {hoursLabel(totalOpen)} ouvertes par semaine · fuseau {data.timezone}
        </span>
        <button type="button" className="co-btn-sm accent" onClick={save} disabled={!dirty || saving}>
          <Save aria-hidden="true" />
          {saving ? "Enregistrement…" : "Enregistrer"}
        </button>
      </div>

      <div className="we-copy">
        <Copy aria-hidden="true" className="size-4" />
        <label>
          Copier le
          <select className="co-input" style={{ width: "auto", padding: "6px 8px" }} value={copyFrom} onChange={(e) => setCopyFrom(Number(e.target.value))}>
            {DAYS.map((day, d) => (
              <option key={day} value={d}>
                {day.toLowerCase()}
              </option>
            ))}
          </select>
          vers
        </label>
        {DAYS.map((day, d) =>
          d === copyFrom ? null : (
            <label key={day}>
              <input
                type="checkbox"
                checked={copyTo.includes(d)}
                onChange={(e) => setCopyTo((list) => (e.target.checked ? [...list, d] : list.filter((x) => x !== d)))}
              />
              {day.slice(0, 3)}
            </label>
          ),
        )}
        <button type="button" className="co-btn-sm" onClick={() => setCopyTo([0, 1, 2, 3, 4, 5, 6].filter((d) => d !== copyFrom))}>
          Tous
        </button>
        <button type="button" className="co-btn-sm" onClick={copyDay} disabled={!copyTo.length}>
          Copier
        </button>
      </div>

      <div
        ref={wrapRef}
        className="we-wrap"
        tabIndex={0}
        role="application"
        aria-label="Semaine type : flèches pour se déplacer, Espace pour ouvrir ou fermer une demi-heure. À la souris ou au doigt, cliquer-glisser trace un rectangle."
        onKeyDown={onKeyDown}
      >
        <div className="we-grid" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endDrag} onPointerCancel={endDrag} onPointerLeave={endDrag}>
          <div className="dh corner" aria-hidden="true" />
          {DAYS.map((day, d) => (
            <div key={day} className="dh">
              {day.slice(0, 3)}
              <small>{hoursLabel(grid[d].filter(Boolean).length)}</small>
            </div>
          ))}
          {Array.from({ length: ROWS }, (_, i) => (
            <Row key={i} i={i} shown={shown} original={original} locks={locks} cursor={cursor} />
          ))}
        </div>
      </div>

      <ul className="we-legend" aria-label="Légende">
        <li>
          <span className="sw open" /> Ouvert
        </li>
        <li>
          <span className="sw closed" /> Fermé
        </li>
        <li>
          <span className="sw added" /> Ajouté (non enregistré)
        </li>
        <li>
          <span className="sw removed" /> Retiré (non enregistré)
        </li>
        <li>
          <span className="sw locked" /> Séance confirmée (verrouillée)
        </li>
      </ul>

      {dirty && (
        <div className="we-summary" role="status">
          <b>Changements à enregistrer</b>
          <ul>
            {changes.map((day) => (
              <li key={day.name}>
                <b>{day.name}</b> :{" "}
                {[
                  ...day.added.map(([a, b]) => `+ ${hhmm(minuteOf(a))}-${hhmm(minuteOf(b))}`),
                  ...day.removed.map(([a, b]) => `- ${hhmm(minuteOf(a))}-${hhmm(minuteOf(b))}`),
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

function Row({
  i,
  shown,
  original,
  locks,
  cursor,
}: {
  i: number;
  shown: Grid;
  original: Grid;
  locks: { grid: Grid; dates: Map<string, string[]> };
  cursor: Cell;
}) {
  const minute = minuteOf(i);
  const hour = minute % 60 === 0;
  return (
    <>
      <div className="th" aria-hidden="true">
        {hour ? hhmm(minute) : ""}
      </div>
      {shown.map((column, d) => {
        const open = column[i];
        const locked = locks.grid[d][i];
        const dates = locks.dates.get(`${d}-${i}`);
        const firstLocked = locked && !(i > 0 && locks.grid[d][i - 1]);
        return (
          <div
            key={d}
            data-cell={`${d}-${i}`}
            className={cn(
              "we-cell",
              hour && "hour",
              open && "open",
              open && !original[d][i] && "added",
              !open && original[d][i] && "removed",
              locked && "locked",
              cursor.d === d && cursor.i === i && "cursor",
            )}
            title={
              locked && dates
                ? `Séance confirmée : ${dates.join(", ")}`
                : `${DAYS[d]} ${hhmm(minute)}-${hhmm(minute + 30)} : ${open ? "ouvert" : "fermé"}`
            }
          >
            {firstLocked && <Lock className="lock" aria-hidden="true" />}
          </div>
        );
      })}
    </>
  );
}
