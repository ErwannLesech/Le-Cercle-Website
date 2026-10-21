import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { CalendarPlus, Repeat } from "lucide-react";
import { useAuth, useI18n } from "@/contexts/AppProviders";
import {
  createBooking,
  dayKey,
  fetchSlots,
  fetchStudentStatus,
  formatDateTime,
  formatDuration,
  formatPrice,
  formatTime,
  localizedOffer,
  viewerTimezone,
  type Booking,
  type CoachProfile,
  type Offer,
} from "@/data/coaching";
import { ApiError } from "@/data/http";
import { useAsync } from "@/hooks/useAsync";
import { downloadIcs } from "@/lib/ics";

const HORIZON_DAYS = 28;
const MIN_AGE = 13;
const ADULT_AGE = 18;

type Success = { bookings: Booking[]; guardianEmailSent: boolean | null };

function ageOn(birth: string): number | null {
  const date = new Date(birth);
  if (Number.isNaN(date.getTime())) return null;
  const now = new Date();
  let years = now.getFullYear() - date.getFullYear();
  if (now.getMonth() < date.getMonth() || (now.getMonth() === date.getMonth() && now.getDate() < date.getDate())) years -= 1;
  return years;
}

/*
  Panneau de réservation du profil d'un coach : séance, créneau, confirmation. Les horaires viennent
  de l'API en UTC et s'affichent dans le fuseau du navigateur. La date de naissance n'est demandée
  qu'une fois (puis retenue côté serveur) ; en dessous de 18 ans, un représentant légal est demandé
  (docs/coaching.md, « Mineurs »).
*/
export function BookingPanel({ coach, initialOfferId }: { coach: CoachProfile; initialOfferId: string | null }) {
  const { t, locale } = useI18n();
  const copy = t.coaching.booking;
  const { user, authReady } = useAuth();
  const location = useLocation();
  const offers = coach.offers;
  const [offerId, setOfferId] = useState(
    offers.find((offer) => offer.id === initialOfferId)?.id ?? offers[0]?.id ?? "",
  );
  const offer: Offer | undefined = offers.find((item) => item.id === offerId);

  const slots = useAsync(
    () => {
      const start = new Date();
      return offer
        ? fetchSlots(coach.slug, offer.id, start, new Date(start.getTime() + HORIZON_DAYS * 86_400_000))
        : Promise.resolve(null);
    },
    [coach.slug, offerId],
  );
  const status = useAsync(() => (user ? fetchStudentStatus() : Promise.resolve(null)), [user?.id]);

  const byDay = useMemo(() => {
    const groups = new Map<string, string[]>();
    for (const start of slots.data?.starts ?? []) {
      const key = dayKey(start);
      groups.set(key, [...(groups.get(key) ?? []), start]);
    }
    return groups;
  }, [slots.data]);
  const days = useMemo(() => [...byDay.keys()], [byDay]);
  const [day, setDay] = useState<string | null>(null);
  const [slot, setSlot] = useState<string | null>(null);
  useEffect(() => {
    setDay(days[0] ?? null);
    setSlot(null);
  }, [days]);

  const [note, setNote] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [guardianName, setGuardianName] = useState("");
  const [guardianEmail, setGuardianEmail] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<Success | null>(null);
  const [forcedBirth, setForcedBirth] = useState(false);
  const [forcedGuardian, setForcedGuardian] = useState(false);

  const known = status.data?.birth_date_known ?? false;
  const askBirth = !known || forcedBirth;
  const typedAge = askBirth && birthDate ? ageOn(birthDate) : null;
  const isMinor = known ? (status.data?.is_minor ?? false) : typedAge !== null && typedAge < ADULT_AGE;
  const needsGuardian = (isMinor && !status.data?.guardian_authorized) || forcedGuardian;
  const tooYoung = typedAge !== null && typedAge < MIN_AGE;

  if (offers.length === 0) return null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!offer || !slot) return;
    setSending(true);
    setError(null);
    try {
      const result = await createBooking(coach.slug, {
        offer_id: offer.id,
        starts_at: slot,
        accept_rules: true,
        note: note.trim() || undefined,
        birth_date: askBirth && birthDate ? birthDate : undefined,
        guardian_name: needsGuardian ? guardianName.trim() || undefined : undefined,
        guardian_email: needsGuardian ? guardianEmail.trim() || undefined : undefined,
      });
      setSuccess({ bookings: result.bookings, guardianEmailSent: result.guardian_email_sent });
    } catch (caught) {
      const code = caught instanceof ApiError ? caught.code : null;
      if (code === "birth_date_required") setForcedBirth(true);
      if (code === "guardian_required") setForcedGuardian(true);
      if (code === "slot_unavailable") slots.reload();
      setError((code && copy.errors[code]) || copy.errors.generic);
    } finally {
      setSending(false);
    }
  };

  if (success) {
    const first = success.bookings[0];
    const waiting = first.status === "awaiting_guardian";
    return (
      <aside className="co-panel" aria-live="polite">
        <div className="co-success">
          <h2>{copy.successTitle}</h2>
          <p>
            <b>{formatDateTime(first.starts_at, locale)}</b>
            {success.bookings.length > 1 && ` (+${success.bookings.length - 1})`}
          </p>
          <p>{waiting ? copy.awaitingGuardian : first.status === "pending_coach" ? copy.pendingCoach : copy.confirmed}</p>
          {waiting && <p>{success.guardianEmailSent ? copy.emailSent : copy.emailFailed}</p>}
          {!waiting && <p className="co-tz">{copy.discordHint}</p>}
          {first.status === "confirmed" && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() =>
                downloadIcs({
                  id: first.id,
                  title: `${first.offer_title} - ${first.coach_name}`,
                  startsAt: first.starts_at,
                  endsAt: first.ends_at,
                  url: first.meeting_url,
                })
              }
            >
              <CalendarPlus size={18} aria-hidden="true" />
              {copy.addCalendar}
            </button>
          )}
          <Link className="btn btn-ink" to="/coaching/mes-seances">
            {copy.mySessions}
          </Link>
          <button type="button" className="btn btn-ghost" onClick={() => setSuccess(null)}>
            {copy.another}
          </button>
        </div>
      </aside>
    );
  }

  const localized = offer ? localizedOffer(offer, locale) : null;
  const next = `/connexion?next=${encodeURIComponent(location.pathname)}`;
  const timesOfDay = day ? (byDay.get(day) ?? []) : [];

  return (
    <aside className="co-panel" aria-label={copy.title}>
      <h2>{copy.title}</h2>

      <div>
        <p className="co-step">{copy.chooseOffer}</p>
        <div className="co-offers">
          {offers.map((item) => {
            const text = localizedOffer(item, locale);
            return (
              <button
                key={item.id}
                type="button"
                className="co-offer"
                aria-pressed={item.id === offerId}
                onClick={() => setOfferId(item.id)}
              >
                <span>
                  <b>{text.title}</b>
                  <small>
                    {formatDuration(item.duration_minutes)}
                    {item.series_size > 1 && (
                      <>
                        {" · "}
                        <Repeat size={12} aria-hidden="true" style={{ display: "inline", verticalAlign: "-1px" }} />{" "}
                        {t.coaching.profile.series
                          .replace("%s", String(item.series_size))
                          .replace("%s", String(item.series_interval_days))}
                      </>
                    )}
                  </small>
                </span>
                <span className="price">{formatPrice(item.price_cents, locale, t.coaching.card.free)}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <p className="co-step">{copy.chooseSlot}</p>
        {slots.loading && <span className="co-skeleton" role="status" aria-label={copy.loadingSlots} style={{ display: "block" }} />}
        {slots.error && <p className="co-error">{copy.slotsError}</p>}
        {slots.data && days.length === 0 && <p className="co-tz">{copy.noSlots}</p>}
        {days.length > 0 && (
          <>
            <div className="co-days" role="group" aria-label={copy.pickDay}>
              {days.map((key) => {
                const first = byDay.get(key)![0];
                const date = new Date(first);
                return (
                  <button key={key} type="button" className="co-day" aria-pressed={key === day} onClick={() => { setDay(key); setSlot(null); }}>
                    <small>{new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "fr-FR", { weekday: "short" }).format(date)}</small>
                    <b>{date.getDate()}</b>
                    <small>{new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "fr-FR", { month: "short" }).format(date)}</small>
                  </button>
                );
              })}
            </div>
            <div className="co-times" role="group" aria-label={copy.pickTime} style={{ marginTop: 12 }}>
              {timesOfDay.map((start) => (
                <button key={start} type="button" className="co-time" aria-pressed={start === slot} onClick={() => setSlot(start)}>
                  {formatTime(start, locale)}
                </button>
              ))}
            </div>
            <p className="co-tz" style={{ marginTop: 10 }}>
              {copy.timezone.replace("%s", viewerTimezone())}
            </p>
          </>
        )}
      </div>

      {slot && offer && localized && (
        <div>
          <p className="co-step">{copy.details}</p>
          <p style={{ margin: "0 0 12px", fontWeight: 700 }}>
            {copy.summary
              .replace("%s", localized.title)
              .replace("%s", formatDateTime(slot, locale))
              .replace("%s", formatPrice(offer.price_cents, locale, t.coaching.card.free))}
          </p>
          {!authReady || status.loading ? (
            user ? <span className="co-skeleton" style={{ display: "block" }} /> : null
          ) : !user ? (
            <div className="co-fields">
              <Link className="btn btn-ink" to={next}>
                {copy.loginCta}
              </Link>
              <p className="hint">{copy.loginHint}</p>
            </div>
          ) : (
            <form className="co-fields" onSubmit={submit}>
              {askBirth && (
                <label>
                  {copy.birthDate}
                  <input
                    type="date"
                    required
                    value={birthDate}
                    max={new Date().toISOString().slice(0, 10)}
                    onChange={(event) => setBirthDate(event.target.value)}
                  />
                  <span className="hint">{copy.birthWhy}</span>
                </label>
              )}
              {tooYoung && <p className="co-error">{copy.errors.too_young}</p>}
              {needsGuardian && !tooYoung && (
                <div className="co-guardian">
                  <b>{copy.guardianTitle}</b>
                  <p>{copy.guardianCopy}</p>
                  <label>
                    {copy.guardianName}
                    <input required maxLength={120} value={guardianName} onChange={(event) => setGuardianName(event.target.value)} />
                  </label>
                  <label>
                    {copy.guardianEmail}
                    <input
                      required
                      type="email"
                      maxLength={200}
                      value={guardianEmail}
                      onChange={(event) => setGuardianEmail(event.target.value)}
                    />
                  </label>
                </div>
              )}
              <label>
                {copy.note}
                <textarea rows={3} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
              </label>
              <label className="co-check">
                <input type="checkbox" required checked={accepted} onChange={(event) => setAccepted(event.target.checked)} />
                <span>{copy.rules}</span>
              </label>
              {error && (
                <p className="co-error" role="alert">
                  {error}
                </p>
              )}
              <button type="submit" className="btn btn-accent" disabled={sending || tooYoung || !accepted}>
                {sending ? copy.submitting : copy.submit}
              </button>
            </form>
          )}
        </div>
      )}
    </aside>
  );
}
