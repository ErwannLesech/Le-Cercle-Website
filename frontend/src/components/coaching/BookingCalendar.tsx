import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useI18n } from "@/contexts/AppProviders";
import type { Calendar, CellState } from "@/data/coaching";
import { cn } from "@/lib/utils";
import { addDays, formatDay, formatTime, hhmm, isoDay, mondayOf, sameDay, timeZoneLabel } from "@/lib/coachingTime";

/*
  Calendrier de réservation (cahier des charges, sections 7.2 et 8.1/8.2).
  - Ordinateur : semaine du lundi au dimanche dans le fuseau du navigateur, sur toute la hauteur
    disponible (aucun défilement) ; les plages sont des blocs de couleur (disponible, réservé, en
    cours de réservation, ma séance), le survol d'un départ montre toute la durée de l'offre.
  - Mobile (< 720 px) : vue jour, défilement horizontal des jours, créneaux en boutons.
  - Clavier : un seul arrêt de tabulation dans la grille, flèches haut/bas (même jour), gauche/droite
    (jour voisin), Début/Fin ; Entrée choisit.
  - États jamais portés par la couleur seule : libellé dans chaque bloc, motif (hachures pour une
    réservation en cours), libellés accessibles, légende toujours visible.
*/

type Props = {
  /** Charge la semaine (lundi local, AAAA-MM-JJ). */
  load: (week: string) => Promise<Calendar>;
  /** Change quand la requête doit être refaite (offre choisie…). */
  reloadKey: string;
  durationMinutes: number | null;
  selected: string | null;
  onSelect: (iso: string) => void;
  nextSlot?: string | null;
  /** Incrémenté pour recharger (créneau pris entre-temps). */
  refreshToken?: number;
  /** Semaine affichée au départ (sinon celle du créneau choisi, sinon la semaine courante). */
  initialWeek?: Date | null;
  /** Aperçu (espace coach) : départs affichés, mais rien n'est cliquable. */
  readOnly?: boolean;
};

type LegendState = CellState | "picked";
const LEGEND: LegendState[] = ["free", "booked", "holding", "mine", "picked"];

export function CalendarLegend({ withPick = true }: { withPick?: boolean }) {
  const { t } = useI18n();
  const c = t.coaching.calendar;
  return (
    <ul className="ag-legend" aria-label={c.legend}>
      {LEGEND.filter((state) => withPick || state !== "picked").map((state) => (
        <li key={state}>
          <span className={cn("sw", state)} aria-hidden="true" />
          {c.states[state]}
        </li>
      ))}
    </ul>
  );
}

export function BookingCalendar({
  load,
  reloadKey,
  durationMinutes,
  selected,
  onSelect,
  nextSlot,
  refreshToken = 0,
  initialWeek,
  readOnly = false,
}: Props) {
  const { t, locale } = useI18n();
  const c = t.coaching.calendar;
  const today = useMemo(() => new Date(), []);
  const [monday, setMonday] = useState<Date>(() => mondayOf(initialWeek ?? (selected ? new Date(selected) : new Date())));
  const [data, setData] = useState<Calendar | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [hovered, setHovered] = useState<number | null>(null);
  const [focusKey, setFocusKey] = useState<number | null>(null);
  const [dayIndex, setDayIndex] = useState<number | null>(null);
  const buttons = useRef(new Map<number, HTMLButtonElement>());

  const week = isoDay(monday);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    load(week).then(
      (result) => {
        if (!active) return;
        setData(result);
        setLoading(false);
      },
      (failure: unknown) => {
        if (!active) return;
        setError(failure instanceof Error ? failure : new Error(String(failure)));
        setLoading(false);
      },
    );
    return () => {
      active = false;
    };
    // `load` change à chaque rendu : la semaine, l'offre et le jeton de rafraîchissement suffisent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [week, reloadKey, refreshToken, attempt]);

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(monday, i)), [monday]);
  const cellMap = useMemo(() => {
    const map = new Map<number, CellState>();
    for (const cell of data?.cells ?? []) map.set(new Date(cell.start).getTime(), cell.state);
    return map;
  }, [data]);
  const starts = useMemo(() => (data?.starts ?? []).map((iso) => new Date(iso).getTime()).sort((a, b) => a - b), [data]);
  const startSet = useMemo(() => new Set(starts), [starts]);

  // Heures affichées : de la première à la dernière heure utile de la semaine (08:00-23:00 sinon),
  // toujours en heures pleines.
  const [firstRow, lastRow] = useMemo(() => {
    const minutes: number[] = [];
    for (const key of [...cellMap.keys(), ...starts]) {
      const date = new Date(key);
      if (date >= monday && date < addDays(monday, 7)) minutes.push(date.getHours() * 60 + date.getMinutes());
    }
    if (!minutes.length) return [8 * 60, 23 * 60];
    const lo = Math.floor(Math.min(...minutes) / 60) * 60;
    const hi = Math.ceil((Math.max(...minutes) + 30) / 60) * 60;
    return [Math.min(lo, 9 * 60), Math.max(hi, Math.min(lo + 6 * 60, 24 * 60))];
  }, [cellMap, starts, monday]);
  const rows = useMemo(() => {
    const result: number[] = [];
    for (let m = firstRow; m < lastRow; m += 30) result.push(m);
    return result;
  }, [firstRow, lastRow]);

  const spanCount = durationMinutes ? Math.max(1, Math.round(durationMinutes / 30)) : 1;
  const selectedKey = selected ? new Date(selected).getTime() : null;

  const latest = data ? new Date(data.latest) : null;
  const prevDisabled = monday <= mondayOf(today);
  const nextDisabled = latest ? addDays(monday, 7) > latest : false;
  const startsThisWeek = starts.filter((key) => key >= monday.getTime() && key < addDays(monday, 7).getTime());

  // Jour affiché sur mobile : le jour du créneau choisi, sinon le premier jour qui a un départ.
  const startsByDay = useMemo(() => days.map((day) => starts.filter((key) => sameDay(new Date(key), day))), [days, starts]);
  useEffect(() => {
    const selectedDay = selectedKey !== null ? days.findIndex((day) => sameDay(day, new Date(selectedKey))) : -1;
    if (selectedDay >= 0) return setDayIndex(selectedDay);
    const first = startsByDay.findIndex((list) => list.length > 0);
    const todayIndex = days.findIndex((day) => sameDay(day, today));
    setDayIndex(first >= 0 ? first : todayIndex >= 0 ? todayIndex : 0);
    // Seulement au changement de semaine ou de données.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [week, data]);

  const tabStop = focusKey !== null && startSet.has(focusKey) ? focusKey : selectedKey !== null && startSet.has(selectedKey) ? selectedKey : (startsThisWeek[0] ?? null);

  const moveFocus = useCallback((key: number | undefined) => {
    if (key === undefined) return;
    setFocusKey(key);
    buttons.current.get(key)?.focus();
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, key: number) => {
    const date = new Date(key);
    const dayStarts = starts.filter((k) => sameDay(new Date(k), date));
    const index = dayStarts.indexOf(key);
    const minute = date.getHours() * 60 + date.getMinutes();
    const nearestOn = (day: Date) => {
      const list = starts.filter((k) => sameDay(new Date(k), day));
      if (!list.length) return undefined;
      return list.reduce((best, k) => {
        const m = new Date(k).getHours() * 60 + new Date(k).getMinutes();
        const b = new Date(best).getHours() * 60 + new Date(best).getMinutes();
        return Math.abs(m - minute) < Math.abs(b - minute) ? k : best;
      });
    };
    let target: number | undefined;
    switch (event.key) {
      case "ArrowDown":
        target = dayStarts[index + 1];
        break;
      case "ArrowUp":
        target = dayStarts[index - 1];
        break;
      case "ArrowRight":
        for (let d = 1; d < 7 && target === undefined; d += 1) target = nearestOn(addDays(date, d));
        break;
      case "ArrowLeft":
        for (let d = 1; d < 7 && target === undefined; d += 1) target = nearestOn(addDays(date, -d));
        break;
      case "Home":
        target = dayStarts[0];
        break;
      case "End":
        target = dayStarts[dayStarts.length - 1];
        break;
      default:
        return;
    }
    event.preventDefault();
    moveFocus(target);
  };

  const goWeek = (delta: number) => {
    setHovered(null);
    setMonday((current) => addDays(current, delta * 7));
  };
  const jumpTo = (iso: string) => setMonday(mondayOf(new Date(iso)));

  const rangeLabel = `${formatDay(days[0], locale, { day: "numeric", month: "short" })} - ${formatDay(days[6], locale, { day: "numeric", month: "short", year: "numeric" })}`;

  const header = (
    <div className="co-cal-nav">
      <button type="button" className="co-icon-btn" onClick={() => goWeek(-1)} disabled={prevDisabled} aria-label={c.prev}>
        <ChevronLeft aria-hidden="true" />
      </button>
      <span className="range" aria-live="polite">
        {rangeLabel}
      </span>
      <button type="button" className="co-today" onClick={() => setMonday(mondayOf(new Date()))} disabled={prevDisabled}>
        {c.today}
      </button>
      <button type="button" className="co-icon-btn" onClick={() => goWeek(1)} disabled={nextDisabled} aria-label={c.next}>
        <ChevronRight aria-hidden="true" />
      </button>
    </div>
  );

  if (error)
    return (
      <div className="co-cal">
        {header}
        <div className="co-cal-empty" role="alert">
          <p>{c.error}</p>
          <button type="button" className="co-btn-sm" onClick={() => setAttempt((n) => n + 1)}>
            {t.coaching.list.retry}
          </button>
        </div>
        <CalendarLegend withPick={!readOnly} />
      </div>
    );

  const showEmpty = !loading && data && durationMinutes !== null && startsThisWeek.length === 0;
  const pickedDay = dayIndex ?? 0;
  const hours = rows.filter((minute) => minute % 60 === 0);

  return (
    <div className="co-cal" aria-busy={loading}>
      {header}
      {loading && !data ? (
        <div className="co-cal-skeleton" role="status" aria-label={c.loading} />
      ) : (
        <>
          {/* Vue semaine (ordinateur) */}
          <div className="co-week ag ag-book" role="group" aria-label={c.label}>
            <div className="ag-head">
              <div className="corner" aria-hidden="true" />
              {days.map((day, index) => (
                <div key={day.toISOString()} className={cn("dh", sameDay(day, today) && "today")}>
                  <span>{formatDay(day, locale, { weekday: "short" }).replace(".", "")}</span>
                  <b>{day.getDate()}</b>
                  <small>{durationMinutes !== null ? c.freeCount(startsByDay[index].length) : ""}</small>
                </div>
              ))}
            </div>
            <div className="ag-body" style={{ "--ag-hours": hours.length } as CSSProperties}>
              <div className="ag-times" aria-hidden="true">
                {hours.map((minute) => (
                  <span key={minute} style={{ top: `${((minute - firstRow) / (lastRow - firstRow)) * 100}%` }}>
                    {hhmm(minute)}
                  </span>
                ))}
              </div>
              {days.map((day) => (
                <BookingDay
                  key={day.toISOString()}
                  day={day}
                  rows={rows}
                  cellMap={cellMap}
                  startSet={startSet}
                  hovered={hovered}
                  selectedKey={selectedKey}
                  spanCount={spanCount}
                  tabStop={tabStop}
                  readOnly={readOnly}
                  durationKnown={durationMinutes !== null}
                  locale={locale}
                  onHover={setHovered}
                  onPick={(key) => {
                    setFocusKey(key);
                    onSelect(new Date(key).toISOString());
                  }}
                  onKeyDown={onKeyDown}
                  register={(key, el) => {
                    if (el) buttons.current.set(key, el);
                    else buttons.current.delete(key);
                  }}
                />
              ))}
            </div>
          </div>

          {/* Vue jour (mobile) */}
          <div className="co-day">
            <div className="co-daystrip" role="group" aria-label={c.days}>
              {days.map((day, index) => (
                <button
                  key={day.toISOString()}
                  type="button"
                  className={cn("co-daychip", startsByDay[index].length === 0 && "none")}
                  aria-pressed={pickedDay === index}
                  onClick={() => setDayIndex(index)}
                >
                  {formatDay(day, locale, { weekday: "short" }).replace(".", "")}
                  <b>{day.getDate()}</b>
                  <small>{durationMinutes !== null ? c.freeCount(startsByDay[index].length) : ""}</small>
                </button>
              ))}
            </div>
            <DaySlots
              day={days[pickedDay]}
              rows={rows}
              cellMap={cellMap}
              startSet={startSet}
              selectedKey={selectedKey}
              readOnly={readOnly}
              locale={locale}
              onPick={(key) => onSelect(new Date(key).toISOString())}
            />
          </div>

          {showEmpty && (
            <div className="co-cal-empty">
              <p>{c.empty}</p>
              <div className="co-badges">
                {!nextDisabled && (
                  <button type="button" className="co-btn-sm" onClick={() => goWeek(1)}>
                    {c.next}
                    <ChevronRight aria-hidden="true" />
                  </button>
                )}
                {nextSlot && new Date(nextSlot) >= addDays(monday, 7) && (
                  <button type="button" className="co-btn-sm accent" onClick={() => jumpTo(nextSlot)}>
                    {c.nextFree} · {formatDay(new Date(nextSlot), locale)}
                  </button>
                )}
              </div>
            </div>
          )}
        </>
      )}
      <CalendarLegend withPick={!readOnly} />
      <p className="co-tz">{t.coaching.booking.timezone(timeZoneLabel(locale))}</p>
    </div>
  );
}

type Item = { key: number; date: Date; state: CellState; start: boolean };

/** Position verticale d'un bloc de la ligne `from` (comprise) à `to` (exclue). */
const rowStyle = (from: number, to: number, total: number): CSSProperties => ({
  top: `${(from / total) * 100}%`,
  height: `${((to - from) / total) * 100}%`,
});

function BookingDay({
  day,
  rows,
  cellMap,
  startSet,
  hovered,
  selectedKey,
  spanCount,
  tabStop,
  readOnly,
  durationKnown,
  locale,
  onHover,
  onPick,
  onKeyDown,
  register,
}: {
  day: Date;
  rows: number[];
  cellMap: Map<number, CellState>;
  startSet: Set<number>;
  hovered: number | null;
  selectedKey: number | null;
  spanCount: number;
  tabStop: number | null;
  readOnly: boolean;
  durationKnown: boolean;
  locale: string;
  onHover: (key: number | null) => void;
  onPick: (key: number) => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>, key: number) => void;
  register: (key: number, el: HTMLButtonElement | null) => void;
}) {
  const { t } = useI18n();
  const c = t.coaching.calendar;
  const total = rows.length;
  const items: Item[] = rows.map((minute) => {
    const date = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(minute / 60), minute % 60);
    // Heure inexistante (passage à l'heure d'été) : la cellule reste fermée.
    const exists = date.getHours() * 60 + date.getMinutes() === minute;
    const key = date.getTime();
    return { key, date, state: exists ? (cellMap.get(key) ?? "closed") : "closed", start: exists && startSet.has(key) };
  });

  // Plages : suites de demi-heures dans le même état.
  const blocks: { state: CellState; from: number; to: number; hasStart: boolean }[] = [];
  items.forEach((item, index) => {
    const last = blocks[blocks.length - 1];
    if (item.state === "closed") return;
    if (last && last.state === item.state && last.to === index) {
      last.to = index + 1;
      last.hasStart ||= item.start;
    } else blocks.push({ state: item.state, from: index, to: index + 1, hasStart: item.start });
  });

  const dayName = formatDay(day, locale, { weekday: "long", day: "numeric", month: "long" });
  const timeOf = (index: number) => (index < items.length ? formatTime(items[index].date, locale) : hhmm(rows[0] + index * 30));
  const indexOf = (key: number | null) => (key === null ? -1 : items.findIndex((item) => item.key === key));
  const pickIndex = indexOf(selectedKey);
  const hoverIndex = hovered !== selectedKey ? indexOf(hovered) : -1;
  const spanEnd = (index: number) => Math.min(total, index + spanCount);

  return (
    <div className="ag-col">
      {blocks.map((block) => {
        const label = block.state === "free" ? c.states.free : c.states[block.state];
        const noStart = block.state === "free" && durationKnown && !block.hasStart;
        return (
          <div
            key={`${block.state}-${block.from}`}
            className={cn("ag-block", block.state, noStart && "nostart", block.to - block.from < 2 && "short")}
            style={rowStyle(block.from, block.to, total)}
            role="img"
            aria-label={`${dayName}, ${timeOf(block.from)} - ${timeOf(block.to)} : ${label}${noStart ? ` (${c.tooShort})` : ""}`}
            title={`${timeOf(block.from)} - ${timeOf(block.to)} · ${label}${noStart ? ` (${c.tooShort})` : ""}`}
          >
            <b>{label}</b>
            <small>
              {timeOf(block.from)} - {timeOf(block.to)}
            </small>
          </div>
        );
      })}
      {items.map((item, index) => {
        if (!item.start) return null;
        if (readOnly)
          return (
            <span
              key={item.key}
              className="ag-start readonly"
              style={rowStyle(index, index + 1, total)}
              aria-hidden="true"
              onMouseEnter={() => onHover(item.key)}
              onMouseLeave={() => onHover(null)}
            />
          );
        return (
          <button
            key={item.key}
            ref={(el) => register(item.key, el)}
            type="button"
            className="ag-start"
            style={rowStyle(index, index + 1, total)}
            tabIndex={tabStop === item.key ? 0 : -1}
            aria-pressed={selectedKey === item.key}
            aria-label={`${dayName}, ${formatTime(item.date, locale)} : ${c.startsAt(formatTime(item.date, locale))}`}
            onMouseEnter={() => onHover(item.key)}
            onMouseLeave={() => onHover(null)}
            onFocus={() => onHover(item.key)}
            onBlur={() => onHover(null)}
            onClick={() => onPick(item.key)}
            onKeyDown={(event) => onKeyDown(event, item.key)}
          />
        );
      })}
      {hoverIndex >= 0 && (
        <div className="ag-pick preview" style={rowStyle(hoverIndex, spanEnd(hoverIndex), total)} aria-hidden="true">
          <b>
            {timeOf(hoverIndex)} - {timeOf(spanEnd(hoverIndex))}
          </b>
        </div>
      )}
      {pickIndex >= 0 && !readOnly && (
        <div className="ag-pick picked" style={rowStyle(pickIndex, spanEnd(pickIndex), total)} aria-hidden="true">
          <b>{c.states.picked}</b>
          <small>
            {timeOf(pickIndex)} - {timeOf(spanEnd(pickIndex))}
          </small>
        </div>
      )}
    </div>
  );
}

function DaySlots({
  day,
  rows,
  cellMap,
  startSet,
  selectedKey,
  readOnly,
  locale,
  onPick,
}: {
  day: Date | undefined;
  rows: number[];
  cellMap: Map<number, CellState>;
  startSet: Set<number>;
  selectedKey: number | null;
  readOnly: boolean;
  locale: string;
  onPick: (key: number) => void;
}) {
  const { t } = useI18n();
  const c = t.coaching.calendar;
  if (!day) return null;
  const items = rows
    .map((minute) => {
      const date = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(minute / 60), minute % 60);
      const key = date.getTime();
      return { key, date, state: cellMap.get(key) ?? "closed", start: startSet.has(key) };
    })
    .filter((item) => item.start || item.state === "booked" || item.state === "holding" || item.state === "mine");
  if (!items.length) return <p className="co-cal-empty">{c.empty}</p>;
  return (
    <div className="co-slots">
      {items.map((item) =>
        item.start ? (
          <button key={item.key} type="button" className="co-slot" aria-pressed={selectedKey === item.key} disabled={readOnly} onClick={() => onPick(item.key)}>
            {formatTime(item.date, locale)}
            <small>{c.states.free}</small>
          </button>
        ) : (
          <div key={item.key} className={cn("co-slot", `state-${item.state}`)} role="img" aria-label={`${formatTime(item.date, locale)} : ${c.states[item.state]}`}>
            {formatTime(item.date, locale)}
            <small>{c.states[item.state]}</small>
          </div>
        ),
      )}
    </div>
  );
}
