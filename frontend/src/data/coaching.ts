import type { Locale } from "@/i18n/translations";
import { api } from "./http";

/*
  Coaching (Lot 2, cf. docs/coaching.md). Les noms suivent l'API (snake_case). Le module est fermé
  par `COACHING_ENABLED` côté backend et par `VITE_COACHING_ENABLED` côté frontend (lib/features.ts).
*/

/** Postes couverts par un coach, dans l'ordre d'affichage. À garder aligné sur COACH_ROLES (backend). */
export const COACH_ROLES = ["top", "jungle", "mid", "adc", "support"] as const;
export type CoachRole = (typeof COACH_ROLES)[number];

/** Langues proposées en filtre (le coach peut en déclarer d'autres : code à deux lettres). */
export const COACH_LANGUAGES = ["fr", "en"] as const;

export type Reference = {
  id: string;
  kind: "achievement" | "team_coached" | "experience";
  title: string;
  organisation: string | null;
  placement: string | null;
  year: number | null;
  url: string | null;
  /** Contrôlée par un administrateur du Cercle. */
  verified: boolean;
};

export type Offer = {
  id: string;
  title: string;
  title_en: string | null;
  description: string | null;
  description_en: string | null;
  format: "individual" | "group";
  duration_minutes: number;
  price_cents: number;
  series_size: number;
  series_interval_days: number;
  is_active: boolean;
  sort_order: number;
};

export type CoachCard = {
  slug: string;
  display_name: string;
  headline: string | null;
  headline_en: string | null;
  photo_url: string | null;
  languages: string[];
  roles: string[];
  specialties: string[];
  is_cercle_member: boolean;
  is_professional: boolean;
  min_price_cents: number | null;
  min_duration_minutes: number | null;
  /** Première disponibilité réservable (UTC), null = aucune sur l'horizon. */
  next_slot: string | null;
  verified_references: number;
};

export type CoachProfile = CoachCard & {
  bio: string | null;
  bio_en: string | null;
  banner_url: string | null;
  intro_video_url: string | null;
  legal_name: string | null;
  timezone: string;
  references: Reference[];
  offers: Offer[];
};

export type SlotsResponse = { timezone: string; starts: string[]; duration_minutes: number };

export type StudentStatus = {
  birth_date_known: boolean;
  is_minor: boolean;
  guardian_authorized: boolean;
  is_coach: boolean;
};

export type BookingStatus =
  | "awaiting_guardian"
  | "pending_coach"
  | "awaiting_payment"
  | "confirmed"
  | "completed"
  | "cancelled"
  | "no_show";

export type Booking = {
  id: string;
  series_id: string | null;
  series_index: number;
  starts_at: string;
  ends_at: string;
  status: BookingStatus;
  held_until: string | null;
  offer_title: string;
  offer_title_en: string | null;
  duration_minutes: number;
  coach_slug: string;
  coach_name: string;
  coach_photo_url: string | null;
  price_cents: number;
  meeting_url: string | null;
  cancelled_by: string | null;
  cancel_reason: string | null;
  session_note: string | null;
  /** Côté coach et administration seulement. */
  student_name: string | null;
  student_avatar_url: string | null;
  student_note: string | null;
  commission_cents: number | null;
  coach_net_cents: number | null;
};

export type BookingInput = {
  offer_id: string;
  starts_at: string;
  accept_rules: true;
  note?: string;
  birth_date?: string;
  guardian_name?: string;
  guardian_email?: string;
};

export type GuardianInfo = {
  student_name: string;
  guardian_name: string;
  expires_at: string;
  already_authorized: boolean;
  sessions: { coach_name: string; offer_title: string; starts_at: string }[];
};

/** Statuts qui occupent encore un créneau et peuvent être annulés. */
export const OPEN_STATUSES: BookingStatus[] = ["awaiting_guardian", "pending_coach", "awaiting_payment", "confirmed"];

// --- Public et élève ---------------------------------------------------------------------

export const fetchCoaches = (filters: { role?: string; language?: string } = {}) => {
  const params = new URLSearchParams();
  if (filters.role) params.set("role", filters.role);
  if (filters.language) params.set("language", filters.language);
  const query = params.toString();
  return api<CoachCard[]>(`/api/coaching/coaches${query ? `?${query}` : ""}`);
};

export const fetchCoach = (slug: string) => api<CoachProfile>(`/api/coaching/coaches/${encodeURIComponent(slug)}`);

export const fetchSlots = (slug: string, offerId: string, start: Date, end: Date) =>
  api<SlotsResponse>(
    `/api/coaching/coaches/${encodeURIComponent(slug)}/slots?offer_id=${offerId}` +
      `&start=${encodeURIComponent(start.toISOString())}&end=${encodeURIComponent(end.toISOString())}`,
  );

export const fetchStudentStatus = () => api<StudentStatus>("/api/coaching/student");

export const createBooking = (slug: string, json: BookingInput) =>
  api<{ bookings: Booking[]; guardian_email_sent: boolean | null }>(
    `/api/coaching/coaches/${encodeURIComponent(slug)}/bookings`,
    { method: "POST", json },
  );

export const fetchMyBookings = () => api<Booking[]>("/api/coaching/bookings");

export const cancelMyBooking = (id: string, reason?: string) =>
  api<Booking>(`/api/coaching/bookings/${id}/cancel`, { method: "POST", json: { reason: reason ?? null } });

export const fetchGuardian = (token: string) => api<GuardianInfo>(`/api/coaching/guardian/${encodeURIComponent(token)}`);

export const authorizeGuardian = (token: string) =>
  api<GuardianInfo>(`/api/coaching/guardian/${encodeURIComponent(token)}`, { method: "POST" });

// --- Espace du coach ---------------------------------------------------------------------

export type ReferenceInput = Pick<Reference, "kind" | "title" | "organisation" | "placement" | "year" | "url">;

export type CoachSelf = CoachProfile & {
  id: string;
  status: "draft" | "pending" | "active" | "suspended";
  employment_type: "independent" | "structure_employee";
  siret: string | null;
  auto_confirm: boolean;
  meeting_url: string | null;
  /** Ce qui manque pour soumettre le profil (clés : headline_and_bio, roles, siret, offer, availability). */
  missing: string[];
};

export type CoachProfileInput = {
  display_name: string;
  headline: string | null;
  headline_en: string | null;
  bio: string | null;
  bio_en: string | null;
  photo_url: string | null;
  banner_url: string | null;
  intro_video_url: string | null;
  languages: string[];
  roles: string[];
  specialties: string[];
  timezone: string;
  auto_confirm: boolean;
  meeting_url: string | null;
  siret: string | null;
  legal_name: string | null;
  references: ReferenceInput[];
};

export type OfferInput = Pick<
  Offer,
  | "title"
  | "title_en"
  | "description"
  | "description_en"
  | "format"
  | "duration_minutes"
  | "price_cents"
  | "series_size"
  | "series_interval_days"
  | "is_active"
  | "sort_order"
>;

export type Rule = { id: string; weekday: number; start_time: string; end_time: string; valid_from: string | null; valid_until: string | null };
export type RuleInput = Omit<Rule, "id">;
export type Exception = { id: string; kind: "block" | "extra"; starts_at: string; ends_at: string; note: string | null };
export type Availability = { timezone: string; rules: Rule[]; exceptions: Exception[] };

export const fetchCoachSelf = () => api<CoachSelf>("/api/coaching/coach/profile");
export const saveCoachProfile = (json: CoachProfileInput) =>
  api<CoachSelf>("/api/coaching/coach/profile", { method: "PUT", json });
export const submitCoachProfile = () => api<CoachSelf>("/api/coaching/coach/submit", { method: "POST" });

export const saveOffer = (json: OfferInput, id?: string) =>
  api<Offer>(id ? `/api/coaching/coach/offers/${id}` : "/api/coaching/coach/offers", {
    method: id ? "PUT" : "POST",
    json,
  });
export const deleteOffer = (id: string) =>
  api<{ result: "deleted" | "deactivated" }>(`/api/coaching/coach/offers/${id}`, { method: "DELETE" });

export const fetchAvailability = () => api<Availability>("/api/coaching/coach/availability");
export const saveRules = (json: RuleInput[]) =>
  api<Availability>("/api/coaching/coach/availability/rules", { method: "PUT", json });
export const addException = (json: Omit<Exception, "id">) =>
  api<Exception>("/api/coaching/coach/availability/exceptions", { method: "POST", json });
export const deleteException = (id: string) =>
  api<void>(`/api/coaching/coach/availability/exceptions/${id}`, { method: "DELETE" });

export const fetchCoachBookings = () => api<Booking[]>("/api/coaching/coach/bookings");
export type CoachAction = "confirm" | "decline" | "cancel" | "complete" | "no-show";
export const coachBookingAction = (id: string, action: CoachAction, reason?: string) =>
  api<Booking>(`/api/coaching/coach/bookings/${id}/${action}`, {
    method: "POST",
    json: action === "decline" || action === "cancel" ? { reason: reason ?? null } : undefined,
  });
export const saveSessionNote = (id: string, content: string, shared_with_student: boolean) =>
  api<Booking>(`/api/coaching/coach/bookings/${id}/note`, { method: "PUT", json: { content, shared_with_student } });

// --- Administration ----------------------------------------------------------------------

export type CoachAdmin = {
  id: string;
  slug: string;
  display_name: string;
  discord_id: string;
  status: CoachSelf["status"];
  employment_type: CoachSelf["employment_type"];
  is_cercle_member: boolean;
  player_id: string | null;
  siret: string | null;
  legal_name: string | null;
  created_at: string;
};

export type CoachingSettings = Record<
  | "commission_bp"
  | "hold_minutes"
  | "guardian_hold_hours"
  | "min_notice_hours"
  | "free_cancel_hours"
  | "min_age"
  | "price_min_cents"
  | "price_max_cents"
  | "slot_step_minutes"
  | "booking_horizon_days"
  | "max_active_bookings",
  number
>;

export const adminListCoaches = () => api<CoachAdmin[]>("/api/admin/coaching/coaches");
export const adminReadCoach = (id: string) => api<CoachSelf>(`/api/admin/coaching/coaches/${id}`);
export const adminCreateCoach = (json: { discord_id: string; display_name: string; is_cercle_member?: boolean }) =>
  api<CoachAdmin>("/api/admin/coaching/coaches", { method: "POST", json });
export const adminUpdateCoach = (
  id: string,
  json: Partial<Pick<CoachAdmin, "status" | "employment_type" | "is_cercle_member">>,
) => api<CoachAdmin>(`/api/admin/coaching/coaches/${id}`, { method: "PUT", json });
export const adminVerifyReference = (coachId: string, referenceId: string, verified: boolean) =>
  api<Reference>(`/api/admin/coaching/coaches/${coachId}/references/${referenceId}/verify`, {
    method: "PUT",
    json: { verified },
  });
export const adminFetchSettings = () => api<CoachingSettings>("/api/admin/coaching/settings");
export const adminSaveSettings = (json: Partial<CoachingSettings>) =>
  api<CoachingSettings>("/api/admin/coaching/settings", { method: "PUT", json });
export const adminListBookings = () => api<Booking[]>("/api/admin/coaching/bookings");
export const adminCancelBooking = (id: string, reason?: string) =>
  api<Booking>(`/api/admin/coaching/bookings/${id}/cancel`, { method: "POST", json: { reason: reason ?? null } });

// --- Aides d'affichage -------------------------------------------------------------------

const localeTag = (locale: Locale) => (locale === "en" ? "en-GB" : "fr-FR");

export const localizedCoach = (coach: Pick<CoachCard, "headline" | "headline_en">, locale: Locale) =>
  (locale === "en" && coach.headline_en) || coach.headline;

export const localizedBio = (coach: Pick<CoachProfile, "bio" | "bio_en">, locale: Locale) =>
  (locale === "en" && coach.bio_en) || coach.bio;

export const localizedOffer = (offer: Pick<Offer, "title" | "title_en" | "description" | "description_en">, locale: Locale) => ({
  title: (locale === "en" && offer.title_en) || offer.title,
  description: (locale === "en" && offer.description_en) || offer.description,
});

/** Prix en euros, ou « Gratuit » : aucune offre n'est payante tant que le paiement n'est pas ouvert. */
export function formatPrice(cents: number, locale: Locale, free: string): string {
  if (cents === 0) return free;
  return new Intl.NumberFormat(localeTag(locale), { style: "currency", currency: "EUR" }).format(cents / 100);
}

export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${String(rest).padStart(2, "0")}` : `${hours} h`;
}

/** Fuseau de la personne qui regarde la page : les créneaux sont toujours affichés dans celui-ci. */
export const viewerTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Paris";

export const formatDay = (iso: string | Date, locale: Locale) =>
  new Intl.DateTimeFormat(localeTag(locale), { weekday: "long", day: "numeric", month: "long" }).format(new Date(iso));

export const formatTime = (iso: string | Date, locale: Locale) =>
  new Intl.DateTimeFormat(localeTag(locale), { hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

export const formatDateTime = (iso: string | Date, locale: Locale) =>
  new Intl.DateTimeFormat(localeTag(locale), {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));

/** Clé de jour locale (AAAA-MM-JJ) d'un instant, dans le fuseau du navigateur. */
export const dayKey = (iso: string | Date) => {
  const date = new Date(iso);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

/** « Demain », « Aujourd'hui » ou la date, pour le prochain créneau d'une carte. */
export function relativeDay(iso: string, locale: Locale, labels: { today: string; tomorrow: string }): string {
  const target = new Date(iso);
  const today = new Date();
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  if (dayKey(target) === dayKey(today)) return labels.today;
  if (dayKey(target) === dayKey(tomorrow)) return labels.tomorrow;
  return new Intl.DateTimeFormat(localeTag(locale), { weekday: "short", day: "numeric", month: "short" }).format(target);
}
