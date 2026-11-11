/*
  Dates et montants du coaching. L'API parle en UTC ; l'élève voit tout dans le fuseau de son
  navigateur (les méthodes locales de `Date` suffisent), le coach édite son agenda semaine par semaine, en minutes
  depuis minuit dans SON fuseau.
*/

export const HALF_HOUR_MS = 30 * 60 * 1000;

export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Paris";
  } catch {
    return "Europe/Paris";
  }
}

/** « 2026-11-12 » en date locale du navigateur. */
export function isoDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function parseDay(value: string): Date {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

/** Lundi (00:00 locale) de la semaine de `date`. */
export function mondayOf(date: Date): Date {
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const offset = (day.getDay() + 6) % 7;
  return addDays(day, -offset);
}

export function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Minutes depuis minuit → « 18:30 » (1440 → « 24:00 »). */
export function hhmm(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function parseHhmm(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return minutes >= 0 && minutes <= 1440 ? minutes : null;
}

const localeTag = (locale: string) => (locale === "en" ? "en-GB" : "fr-FR");

export function euros(cents: number, locale = "fr"): string {
  return new Intl.NumberFormat(localeTag(locale), { style: "currency", currency: "EUR" }).format(cents / 100);
}

export function formatDateTime(iso: string | Date, locale = "fr", options?: Intl.DateTimeFormatOptions): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  return new Intl.DateTimeFormat(localeTag(locale), options ?? { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(date);
}

export function formatTime(iso: string | Date, locale = "fr"): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  return new Intl.DateTimeFormat(localeTag(locale), { hour: "2-digit", minute: "2-digit" }).format(date);
}

export function formatDay(date: Date, locale = "fr", options?: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(localeTag(locale), options ?? { weekday: "short", day: "numeric", month: "short" }).format(date);
}

export function formatShortDateTime(iso: string, locale = "fr"): string {
  return formatDateTime(iso, locale, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** Nom lisible du fuseau du navigateur (« heure de Paris »…). */
export function timeZoneLabel(locale = "fr"): string {
  try {
    const parts = new Intl.DateTimeFormat(localeTag(locale), { timeZoneName: "long" }).formatToParts(new Date());
    return parts.find((part) => part.type === "timeZoneName")?.value ?? browserTimeZone();
  } catch {
    return browserTimeZone();
  }
}

export function durationLabel(minutes: number, locale = "fr"): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  if (!m) return locale === "en" ? `${h} h` : `${h} h`;
  return `${h} h ${String(m).padStart(2, "0")}`;
}

/** Âge révolu à une date (calcul côté navigateur, uniquement pour afficher le bon champ). */
export function ageOn(birth: string, on: Date): number {
  const b = parseDay(birth);
  let age = on.getFullYear() - b.getFullYear();
  if (on.getMonth() < b.getMonth() || (on.getMonth() === b.getMonth() && on.getDate() < b.getDate())) age -= 1;
  return age;
}

/** Lien « Ajouter à Google Agenda » (aucune donnée envoyée tant que la personne ne clique pas). */
export function googleCalendarUrl(title: string, start: string, end: string, details: string): string {
  const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const query = new URLSearchParams({ action: "TEMPLATE", text: title, dates: `${stamp(start)}/${stamp(end)}`, details });
  return `https://calendar.google.com/calendar/render?${query}`;
}

/** Commission arrondie au centime, demi vers le haut (même règle que le backend). */
export function computeAmounts(priceCents: number, commissionBps: number): { commission: number; net: number } {
  const commission = Math.floor((priceCents * commissionBps + 5000) / 10000);
  return { commission, net: priceCents - commission };
}

/** Ton de la pastille d'état d'une séance (ok, attente, alerte). */
export function statusTone(status: string): string {
  if (status === "confirmed" || status === "completed") return "ok";
  if (status === "pending_payment" || status === "pending_parent") return "wait";
  if (status.startsWith("cancelled") || status === "no_show_coach") return "warn";
  return "";
}
