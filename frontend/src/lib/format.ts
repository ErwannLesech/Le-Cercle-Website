/** 14.09.2026 - même écriture que les maquettes (points, jour en premier). */
export function formatDate(iso: string): string {
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()}`;
}

/** Valeur pour un <input type="datetime-local"> (heure locale, sans fuseau). */
export function toLocalInput(iso: string | Date): string {
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Initiales d'un pseudo pour les pastilles (« Cercle Nova » → « CN »). */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters =
    words.length > 1 ? [words[0], words[1]].map((w) => Array.from(w)[0]) : Array.from(words[0] ?? "?").slice(0, 2);
  return letters.join("").toUpperCase();
}

export const intlLocale = (locale: "fr" | "en") => (locale === "fr" ? "fr-FR" : "en-GB");

/** « il y a 3 min », « à l’instant » : fraîcheur d'une synchronisation. */
export function formatRelativeMinutes(iso: string | null, locale: "fr" | "en"): string | null {
  if (!iso) return null;
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return locale === "fr" ? "à l’instant" : "just now";
  const rtf = new Intl.RelativeTimeFormat(intlLocale(locale), { numeric: "auto" });
  return rtf.format(-minutes, "minute");
}

/** Durée écoulée depuis une date : « 12 min » ou « 1h04 » (partie en cours). */
export function formatElapsedMinutes(iso: string | null): string | null {
  if (!iso) return null;
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours}h${String(minutes % 60).padStart(2, "0")}` : `${minutes} min`;
}

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/**
 * Quand a lieu un événement, dans le fuseau du visiteur : « sam. 3 oct. 2026 · 19:00 »,
 * « … · 19:00 – 22:00 » (même jour) ou « 3 – 5 oct. 2026 · 19:00 » (plusieurs jours : la date
 * de début, les heures de fin ne comptent plus). La durée est à part : `formatEventDuration`.
 */
export function formatEventWhen(startIso: string, endIso: string | null, locale: "fr" | "en"): string {
  const start = new Date(startIso);
  const end = endIso ? new Date(endIso) : null;
  const tag = intlLocale(locale);
  const day = new Intl.DateTimeFormat(tag, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  const shortDay = new Intl.DateTimeFormat(tag, { day: "numeric", month: "short", year: "numeric" });
  const time = new Intl.DateTimeFormat(tag, { hour: "2-digit", minute: "2-digit" });
  if (!end) return `${day.format(start)} · ${time.format(start)}`;
  if (sameDay(start, end)) return `${day.format(start)} · ${time.format(start)} – ${time.format(end)}`;
  // Même mois : « 3 – 5 oct. 2026 » ; sinon les deux dates en entier.
  const sameMonth = start.getFullYear() === end.getFullYear() && start.getMonth() === end.getMonth();
  const range = sameMonth
    ? `${start.getDate()} – ${shortDay.format(end)}`
    : `${shortDay.format(start)} → ${shortDay.format(end)}`;
  return `${range} · ${time.format(start)}`;
}

/** Durée d'un événement : « 45 min », « 4 h », « 1 h 30 » (même jour) ou « 3 jours » (plusieurs jours, inclus). */
export function formatEventDuration(startIso: string, endIso: string | null, locale: "fr" | "en"): string | null {
  if (!endIso) return null;
  const start = new Date(startIso);
  const end = new Date(endIso);
  if (end <= start) return null;
  if (!sameDay(start, end)) {
    const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const days = Math.round((midnight(end) - midnight(start)) / 86_400_000) + 1;
    return `${days} ${locale === "fr" ? "jours" : "days"}`;
  }
  const minutes = Math.round((end.getTime() - start.getTime()) / 60_000);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, "0")}`;
}

/** Jour et mois abrégé d'une date, pour les pastilles de calendrier : { day: "03", month: "oct." }. */
export function dayMonth(iso: string, locale: "fr" | "en"): { day: string; month: string } {
  const date = new Date(iso);
  return {
    day: String(date.getDate()).padStart(2, "0"),
    month: new Intl.DateTimeFormat(intlLocale(locale), { month: "short" }).format(date),
  };
}

/** Temps restant découpé en jours / heures / minutes (jamais négatif). */
export function countdownParts(ms: number): { days: number; hours: number; minutes: number } {
  const total = Math.max(0, Math.floor(ms / 60_000));
  return { days: Math.floor(total / 1440), hours: Math.floor((total % 1440) / 60), minutes: total % 60 };
}

/** « Entre %1 et %2 » → valeurs ; « %s » → première valeur (textes d'interface à trous). */
export const fillTemplate = (template: string, ...values: (string | number)[]) =>
  template.replace(/%(\d|s)/g, (_, key: string) => String(values[key === "s" ? 0 : Number(key) - 1] ?? ""));
