/*
  Fichier de calendrier (.ics) d'une séance de coaching : l'élève l'ajoute à son agenda en un clic.
  Les dates sont en UTC (suffixe Z) : l'agenda les affiche dans le fuseau de la personne.
*/

const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/** Échappement des textes (RFC 5545) : antislash, virgule, point-virgule et retours à la ligne. */
const text = (value: string) =>
  value.replace(/\\/g, "\\\\").replace(/[;,]/g, (character) => `\\${character}`).replace(/\r?\n/g, "\\n");

export type IcsEvent = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  description?: string;
  url?: string | null;
};

export function buildIcs(event: IcsEvent): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Le Cercle//Coaching//FR",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${event.id}@le-cercle-coaching`,
    `DTSTAMP:${stamp(new Date().toISOString())}`,
    `DTSTART:${stamp(event.startsAt)}`,
    `DTEND:${stamp(event.endsAt)}`,
    `SUMMARY:${text(event.title)}`,
  ];
  if (event.description) lines.push(`DESCRIPTION:${text(event.description)}`);
  if (event.url) lines.push(`URL:${event.url}`);
  lines.push("END:VEVENT", "END:VCALENDAR");
  return lines.join("\r\n");
}

/** Télécharge le fichier dans le navigateur (aucune donnée n'est envoyée au serveur). */
export function downloadIcs(event: IcsEvent, filename = "seance-coaching.ics") {
  const url = URL.createObjectURL(new Blob([buildIcs(event)], { type: "text/calendar;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
