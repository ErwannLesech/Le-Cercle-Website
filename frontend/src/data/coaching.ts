/*
  Coaching payant (Lot 2) : types et appels à l'API (cf. backend/app/api/coaching*.py et
  docs/coaching.md). Les heures circulent en UTC (ISO 8601) ; l'affichage se fait dans le fuseau
  du navigateur (élève) ou du coach (grille d'édition, minutes depuis minuit).
*/
import { api } from "./http";

export type CoachRole = "top" | "jungle" | "mid" | "adc" | "support";
export const COACH_ROLES: CoachRole[] = ["top", "jungle", "mid", "adc", "support"];
export type SessionType = "individual" | "duo" | "team" | "coach_training";
export const SESSION_TYPES: SessionType[] = ["individual", "duo", "team", "coach_training"];
export type CoachStatus = "draft" | "pending" | "active" | "suspended";
export const COACH_STATUS_LABEL: Record<CoachStatus, string> = {
  draft: "Brouillon",
  pending: "À valider",
  active: "Actif",
  suspended: "Suspendu",
};
export type CellState = "free" | "booked" | "holding" | "closed" | "mine";
export type BookingStatus =
  | "pending_payment"
  | "pending_parent"
  | "confirmed"
  | "completed"
  | "no_show_student"
  | "no_show_coach"
  | "cancelled_student"
  | "cancelled_coach"
  | "cancelled_admin"
  | "expired";

export const PENDING_STATUSES: BookingStatus[] = ["pending_payment", "pending_parent"];
export const PAID_STATUSES: BookingStatus[] = ["confirmed", "completed", "no_show_student", "no_show_coach"];

export type Offer = {
  id: string;
  title: string;
  description: string | null;
  duration_minutes: number;
  price_cents: number;
  session_type: SessionType;
  max_participants: number;
  active: boolean;
  position: number;
};

export type CoachReference = {
  id: string;
  team_or_org: string;
  role: string | null;
  period: string | null;
  result: string | null;
  url: string | null;
  verified: boolean;
  verified_at?: string | null;
};

export type MethodStep = { id?: string; title: string; body: string | null };

export type PublicCoach = {
  slug: string;
  status: CoachStatus;
  display_name: string;
  tagline: string | null;
  bio: string | null;
  roles: CoachRole[];
  languages: string[];
  specialties: string[];
  location: string | null;
  timezone: string;
  photo_url: string | null;
  banner_url: string | null;
  member_badge: boolean;
  verified_references: boolean;
  offers: Offer[];
  references: CoachReference[];
  method_steps: MethodStep[];
  bookable: boolean;
  next_slot: string | null;
  min_price_cents: number | null;
};

export type CoachingInfo = {
  commission_bps: number;
  min_notice_hours: number;
  refund_deadline_hours: number;
  booking_horizon_days: number;
  hold_minutes: number;
  parent_hold_hours: number;
  terms_version: string;
};

export type Calendar = {
  range_start: string;
  range_end: string;
  timezone: string;
  coach_timezone: string;
  earliest: string;
  latest: string;
  cells: { start: string; state: CellState }[];
  starts: string[];
  bookable: boolean;
};

export type StudentProfile = {
  birth_date_set: boolean;
  consent: { valid_until: string; parent_email: string } | null;
  is_coach: boolean;
};

export type BookingInput = {
  coach_slug: string;
  offer_id: string;
  starts_at: string;
  note?: string;
  participants?: string[];
  accept_terms: boolean;
  no_account_sharing: boolean;
  lol_account: boolean;
  withdrawal_ack: boolean;
  non_refundable_ack: boolean;
  birth_date?: string;
  parent_email?: string;
};

export type BookingCreated = {
  id: string;
  status: BookingStatus;
  payer_kind: "student" | "parent";
  hold_expires_at: string | null;
  checkout_url: string | null;
};

type BookingBase = {
  id: string;
  status: BookingStatus;
  starts_at: string;
  ends_at: string;
  price_cents: number;
  offer_title: string;
  duration_minutes: number;
  session_type: SessionType;
  participants: string[];
  refundable_until: string;
  hold_expires_at: string | null;
  cancelled_by: "student" | "coach" | "admin" | "system" | null;
  cancel_reason: string | null;
  cancelled_at: string | null;
  confirmed_at: string | null;
  coach_report: string | null;
  no_show_reported_at: string | null;
  amount_refunded_cents: number;
  payer_kind: "student" | "parent";
  created_at: string;
  student_note: string | null;
};

export type StudentBooking = BookingBase & {
  coach: { slug: string; display_name: string; photo_url: string | null; timezone: string };
  coach_contact: { discord: string | null; visio_url: string | null } | null;
};

export type CoachBooking = BookingBase & {
  student: { display_name: string; avatar_url: string | null };
  minor: boolean;
  commission_cents: number;
  coach_net_cents: number;
  paid: boolean;
};

export type CoachPaymentRow = CoachBooking & {
  payment_status: string | null;
  refunds: { amount_cents: number; commission_refunded_cents: number; initiated_by: string; status: string; created_at: string }[];
};

export type ConsentView = {
  status: BookingStatus;
  student_name: string;
  coach: { display_name: string; photo_url: string | null; slug: string };
  offer_title: string;
  duration_minutes: number;
  starts_at: string;
  ends_at: string;
  price_cents: number;
  refundable_until: string;
  refund_deadline_hours: number;
  expires_at: string;
  expired: boolean;
  accepted_at: string | null;
  consent_valid_until: string | null;
  terms_version: string;
};

// --- Public et élève ------------------------------------------------------------------------

export const fetchCoachingInfo = () => api<CoachingInfo>("/api/coaching/info");
export const fetchCoaches = () => api<PublicCoach[]>("/api/coaching/coaches");
export const fetchCoach = (slug: string) => api<PublicCoach>(`/api/coaching/coaches/${encodeURIComponent(slug)}`);

export function fetchCalendar(slug: string, params: { week: string; offerId?: string | null; tz: string }) {
  const query = new URLSearchParams({ week: params.week, tz: params.tz });
  if (params.offerId) query.set("offer_id", params.offerId);
  return api<Calendar>(`/api/coaching/coaches/${encodeURIComponent(slug)}/calendar?${query}`);
}

export const fetchStudentProfile = () => api<StudentProfile>("/api/coaching/me");
export const createBooking = (input: BookingInput) =>
  api<BookingCreated>("/api/coaching/bookings", { method: "POST", json: input });
export const fetchMyBookings = () => api<StudentBooking[]>("/api/coaching/bookings");
export function fetchMyBooking(id: string, sessionId?: string | null) {
  const query = sessionId ? `?session_id=${encodeURIComponent(sessionId)}` : "";
  return api<StudentBooking>(`/api/coaching/bookings/${id}${query}`);
}
export const resumeCheckout = (id: string) =>
  api<{ checkout_url: string }>(`/api/coaching/bookings/${id}/checkout`, { method: "POST" });
export const cancelMyBooking = (id: string) =>
  api<StudentBooking>(`/api/coaching/bookings/${id}/cancel`, { method: "POST" });
export const reportCoachNoShow = (id: string) =>
  api<StudentBooking>(`/api/coaching/bookings/${id}/report-no-show`, { method: "POST" });
export const icsUrl = (id: string) => `/api/coaching/bookings/${id}/ics`;

// --- Représentant légal ----------------------------------------------------------------------

export const fetchConsent = (token: string) => api<ConsentView>(`/api/coaching/accord/${encodeURIComponent(token)}`);
export const acceptConsent = (token: string) =>
  api<ConsentView>(`/api/coaching/accord/${encodeURIComponent(token)}/accept`, { method: "POST", json: { accept: true } });
export const consentCheckout = (token: string) =>
  api<{ checkout_url: string }>(`/api/coaching/accord/${encodeURIComponent(token)}/checkout`, { method: "POST" });
export const syncConsent = (token: string, sessionId: string) =>
  api<ConsentView>(
    `/api/coaching/accord/${encodeURIComponent(token)}/sync?session_id=${encodeURIComponent(sessionId)}`,
    { method: "POST" },
  );

// --- Espace coach -----------------------------------------------------------------------------

export type CoachPrivate = {
  id: string;
  user_id: string;
  slug: string;
  status: CoachStatus;
  display_name: string;
  tagline: string | null;
  bio: string | null;
  roles: CoachRole[];
  languages: string[];
  specialties: string[];
  location: string | null;
  timezone: string;
  buffer_minutes: number;
  photo_url: string | null;
  banner_url: string | null;
  siret: string | null;
  discord_private: string | null;
  visio_url: string | null;
  member_badge: boolean;
  stripe: {
    connected: boolean;
    charges_enabled: boolean;
    payouts_enabled: boolean;
    details_submitted: boolean;
    requirements_due: string[];
  };
  missing: string[];
  created_at: string;
  updated_at: string;
};

export type CoachSpaceData = {
  coach: CoachPrivate;
  bookable: boolean;
  references: CoachReference[];
  method_steps: MethodStep[];
  offers: Offer[];
  settings: {
    commission_bps: number;
    min_price_cents: number;
    max_price_cents: number | null;
    refund_deadline_hours: number;
    booking_horizon_days: number;
    min_notice_hours: number;
  };
  stripe_configured: boolean;
};

export type ProfileInput = Pick<
  CoachPrivate,
  | "display_name"
  | "tagline"
  | "bio"
  | "roles"
  | "languages"
  | "specialties"
  | "location"
  | "timezone"
  | "buffer_minutes"
  | "photo_url"
  | "banner_url"
  | "siret"
  | "discord_private"
  | "visio_url"
>;

export type OfferInput = Omit<Offer, "id">;
export type WeeklySlot = { weekday: number; start_local: number; end_local: number };
export type CoachException = { id: string; date_local: string; start_local: number; end_local: number; kind: "open" | "closed" };
export type LockedCell = { booking_id: string; date_local: string; weekday: number; start_local: number; end_local: number };
export type AvailabilityData = {
  timezone: string;
  weekly: WeeklySlot[];
  exceptions: CoachException[];
  locked: LockedCell[];
};

export type CoachStats = {
  months: { month: string; sessions: number; gross_cents: number; net_cents: number; refunded_cents: number }[];
  by_status: Partial<Record<BookingStatus, number>>;
};

const C = "/api/coaching/coach";
export const fetchCoachSpace = () => api<CoachSpaceData>(`${C}/me`);
export const saveCoachProfile = (input: ProfileInput) => api<CoachSpaceData>(`${C}/me`, { method: "PUT", json: input });
export type ReferenceInput = Omit<CoachReference, "verified" | "verified_at" | "id"> & { id?: string };
export const saveReferences = (references: ReferenceInput[]) =>
  api<CoachSpaceData>(`${C}/me/references`, { method: "PUT", json: { references } });
export const saveMethod = (steps: MethodStep[]) => api<CoachSpaceData>(`${C}/me/method`, { method: "PUT", json: { steps } });
export const submitForReview = () => api<CoachSpaceData>(`${C}/me/submit`, { method: "POST" });
export const createOffer = (input: OfferInput) => api<Offer>(`${C}/offers`, { method: "POST", json: input });
export const updateOffer = (id: string, input: OfferInput) => api<Offer>(`${C}/offers/${id}`, { method: "PUT", json: input });
export const deleteOffer = (id: string) => api<{ deleted: boolean }>(`${C}/offers/${id}`, { method: "DELETE" });
export const fetchAvailability = () => api<AvailabilityData>(`${C}/availability`);
export const saveWeekly = (slots: WeeklySlot[]) =>
  api<AvailabilityData>(`${C}/availability/weekly`, { method: "PUT", json: { slots } });
export const closePeriod = (input: { from_date: string; to_date: string; start_local?: number | null; end_local?: number | null }) =>
  api<AvailabilityData>(`${C}/availability/close`, { method: "POST", json: input });
export const openSlot = (input: { date_local: string; start_local: number; end_local: number }) =>
  api<AvailabilityData>(`${C}/availability/open`, { method: "POST", json: input });
export const deleteException = (id: string) =>
  api<AvailabilityData>(`${C}/availability/exceptions/${id}`, { method: "DELETE" });
export function fetchPreviewCalendar(params: { week: string; offerId?: string | null; tz: string }) {
  const query = new URLSearchParams({ week: params.week, tz: params.tz });
  if (params.offerId) query.set("offer_id", params.offerId);
  return api<Calendar>(`${C}/calendar?${query}`);
}
export const stripeOnboarding = () => api<{ url: string }>(`${C}/stripe/onboarding`, { method: "POST" });
export const stripeRefresh = () => api<CoachSpaceData>(`${C}/stripe/refresh`, { method: "POST" });
export const stripeDashboard = () => api<{ url: string }>(`${C}/stripe/dashboard`, { method: "POST" });
export const fetchCoachPayments = () => api<CoachPaymentRow[]>(`${C}/payments`);
export const fetchCoachBookings = (scope: "upcoming" | "past") => api<CoachBooking[]>(`${C}/bookings?scope=${scope}`);
export const coachCancelBooking = (id: string, reason: string) =>
  api<CoachBooking>(`${C}/bookings/${id}/cancel`, { method: "POST", json: { reason } });
export const coachCloseBooking = (id: string, outcome: "completed" | "no_show_student", report: string) =>
  api<CoachBooking>(`${C}/bookings/${id}/close`, { method: "POST", json: { outcome, report } });
export const coachSaveReport = (id: string, report: string) =>
  api<CoachBooking>(`${C}/bookings/${id}/report`, { method: "PUT", json: { report } });
export const fetchCoachStats = () => api<CoachStats>(`${C}/stats`);

export async function uploadCoachMedia(file: File): Promise<{ url: string }> {
  const body = new FormData();
  body.append("file", file);
  const response = await fetch(`${C}/media`, { method: "POST", body, credentials: "same-origin" });
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = (data as { detail?: unknown } | null)?.detail;
    throw new Error(typeof detail === "string" ? detail : "L’import a échoué.");
  }
  return data as { url: string };
}

// --- Administration --------------------------------------------------------------------------

export type CoachingSettings = {
  commission_bps: number;
  min_price_cents: number;
  max_price_cents: number | null;
  booking_horizon_days: number;
  min_notice_hours: number;
  refund_deadline_hours: number;
  hold_minutes: number;
  parent_hold_hours: number;
  max_upcoming_per_student: number;
  updated_at: string;
  coaching_public: boolean;
  stripe_configured: boolean;
  stripe_test_mode: boolean;
  webhook_configured: boolean;
};

export type AdminCoachRow = {
  id: string;
  slug: string;
  status: CoachStatus;
  display_name: string;
  photo_url: string | null;
  user_name: string;
  user_avatar: string | null;
  member_badge: boolean;
  siret_masked: string | null;
  stripe_account_id: string | null;
  charges_enabled: boolean;
  payouts_enabled: boolean;
  upcoming_count: number;
  coach_cancellations: number;
  active_offers: number;
  unverified_references: number;
};

export type AdminCoachDetail = {
  coach: CoachPrivate;
  user: { display_name: string; avatar_url: string | null } | null;
  bookable: boolean;
  stripe_account_id: string | null;
  stripe_dashboard_url: string | null;
  references: CoachReference[];
  method_steps: MethodStep[];
  offers: Offer[];
  bookings_by_status: Partial<Record<BookingStatus, number>>;
  stripe_error?: string | null;
};

export type AdminBooking = CoachBooking & {
  coach: { id: string; slug: string; display_name: string };
  commission_bps: number;
  payment_id: string | null;
  payment_status: string | null;
  payment_intent_id: string | null;
  stripe_account_id: string | null;
  accepted_terms_version: string;
  accepted_at: string;
  refunds?: AdminRefund[];
};

export type AdminRefund = {
  id: string;
  amount_cents: number;
  commission_refunded_cents: number;
  reason: string;
  initiated_by: string;
  status: "pending" | "succeeded" | "failed" | "canceled";
  stripe_refund_id: string | null;
  failure_message: string | null;
  created_at: string;
};

export type AdminPayment = {
  id: string;
  booking_id: string;
  stripe_account_id: string;
  payment_intent_id: string | null;
  charge_id: string | null;
  amount_cents: number;
  commission_cents: number;
  amount_refunded_cents: number;
  status: "succeeded" | "partially_refunded" | "refunded" | "disputed";
  created_at: string;
  starts_at: string;
  booking_status: BookingStatus;
  payer_kind: "student" | "parent";
  coach_name: string;
  student_name: string;
  offer_title: string;
  refunds: AdminRefund[];
  stripe_url: string;
};

export type AdminDispute = {
  id: string;
  stripe_dispute_id: string;
  stripe_account_id: string | null;
  amount_cents: number;
  reason: string | null;
  status: string;
  evidence_due_by: string | null;
  created_at: string;
  booking_id: string | null;
  coach_name: string | null;
  student_name: string | null;
  stripe_url: string;
};

export type AdminUserHit = { id: string; display_name: string; avatar_url: string | null; is_coach: boolean; is_beta: boolean };
export type AuditEntry = {
  id: string;
  actor_label: string;
  action: string;
  entity: string;
  entity_id: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  at: string;
};
export type Indicators = {
  since: string;
  until: string;
  bookings_by_status: Partial<Record<BookingStatus, number>>;
  sessions_paid: number;
  cancellation_rate: number;
  payments: number;
  gross_cents: number;
  refunded_cents: number;
  commission_cents: number;
  estimated_stripe_fees_cents: number;
  estimated_margin_cents: number;
};

const A = "/api/admin/coaching";
export const adminFetchSettings = () => api<CoachingSettings>(`${A}/settings`);
export const adminSaveSettings = (input: Omit<CoachingSettings, "updated_at" | "coaching_public" | "stripe_configured" | "stripe_test_mode" | "webhook_configured">) =>
  api<CoachingSettings>(`${A}/settings`, { method: "PUT", json: input });
export const adminSearchUsers = (q: string) => api<AdminUserHit[]>(`${A}/users?q=${encodeURIComponent(q)}`);
export const adminFetchCoaches = () => api<AdminCoachRow[]>(`${A}/coaches`);
export const adminFetchCoach = (id: string) => api<AdminCoachDetail>(`${A}/coaches/${id}`);
export const adminCreateCoach = (input: { user_id: string; slug: string; display_name?: string; email?: string }) =>
  api<AdminCoachDetail>(`${A}/coaches`, { method: "POST", json: input });
export const adminSetCoachStatus = (id: string, status: CoachStatus, reason?: string) =>
  api<AdminCoachDetail>(`${A}/coaches/${id}/status`, { method: "PUT", json: { status, reason } });
export const adminSetCoachBadge = (id: string, member_badge: boolean) =>
  api<AdminCoachDetail>(`${A}/coaches/${id}/badge`, { method: "PUT", json: { member_badge } });
export const adminSetCoachSlug = (id: string, slug: string) =>
  api<AdminCoachDetail>(`${A}/coaches/${id}/slug`, { method: "PUT", json: { slug } });
export const adminVerifyReference = (coachId: string, refId: string, verified: boolean) =>
  api<AdminCoachDetail>(`${A}/coaches/${coachId}/references/${refId}/verify`, { method: verified ? "POST" : "DELETE" });
export const adminCreateStripeAccount = (id: string, email?: string) =>
  api<AdminCoachDetail>(`${A}/coaches/${id}/stripe-account`, { method: "POST", json: { email: email || null } });
export const adminRefreshStripe = (id: string) => api<AdminCoachDetail>(`${A}/coaches/${id}/stripe-refresh`, { method: "POST" });
export function adminFetchBookings(filters: { status?: string; coach_id?: string; since?: string; until?: string; q?: string; reported?: boolean }) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) query.set(key, String(value));
  return api<AdminBooking[]>(`${A}/bookings?${query}`);
}
export const adminFetchBooking = (id: string) => api<AdminBooking>(`${A}/bookings/${id}`);
export const adminCancelBooking = (id: string, reason: string, amount_cents: number | null) =>
  api<AdminBooking>(`${A}/bookings/${id}/cancel`, { method: "POST", json: { reason, amount_cents } });
export const adminValidateNoShow = (id: string) => api<AdminBooking>(`${A}/bookings/${id}/no-show-coach`, { method: "POST" });
export const adminCloseBooking = (id: string) => api<AdminBooking>(`${A}/bookings/${id}/close`, { method: "POST" });
export const adminEvidence = (id: string) => api<Record<string, unknown>>(`${A}/bookings/${id}/evidence`);
export const adminFetchPayments = (status?: string) =>
  api<AdminPayment[]>(`${A}/payments${status ? `?status=${status}` : ""}`);
export const adminRefund = (paymentId: string, reason: string, amount_cents: number | null) =>
  api<AdminRefund>(`${A}/payments/${paymentId}/refund`, { method: "POST", json: { reason, amount_cents } });
export const adminRetryRefund = (refundId: string) => api<AdminRefund>(`${A}/refunds/${refundId}/retry`, { method: "POST" });
export const adminFetchDisputes = () => api<AdminDispute[]>(`${A}/disputes`);
export const adminFetchBeta = () => api<{ id: string; display_name: string; avatar_url: string | null }[]>(`${A}/beta`);
export const adminAddBeta = (user_id: string) =>
  api<{ id: string; display_name: string; avatar_url: string | null }[]>(`${A}/beta`, { method: "POST", json: { user_id } });
export const adminRemoveBeta = (userId: string) =>
  api<{ id: string; display_name: string; avatar_url: string | null }[]>(`${A}/beta/${userId}`, { method: "DELETE" });
export const adminFetchAudit = (q: string, page: number) =>
  api<{ items: AuditEntry[]; total: number; page: number; page_size: number }>(
    `${A}/audit?page=${page}${q ? `&q=${encodeURIComponent(q)}` : ""}`,
  );
export function adminFetchIndicators(since?: string, until?: string) {
  const query = new URLSearchParams();
  if (since) query.set("since", since);
  if (until) query.set("until", until);
  return api<Indicators>(`${A}/indicators?${query}`);
}
export function adminExportUrl(since?: string, until?: string) {
  const query = new URLSearchParams();
  if (since) query.set("since", since);
  if (until) query.set("until", until);
  return `${A}/export.csv?${query}`;
}

// --- Fonctionnalités visibles ----------------------------------------------------------------

export const fetchFeatures = () => api<{ coaching: boolean }>("/api/auth/features");
