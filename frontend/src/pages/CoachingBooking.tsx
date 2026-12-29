import { useEffect, useState } from "react";
import { Link, Navigate, useLocation, useParams, useSearchParams } from "react-router-dom";
import { CalendarPlus, Check, Download, Loader2, X } from "lucide-react";
import { useAuth, useI18n } from "@/contexts/AppProviders";
import { fetchMyBooking, icsUrl, PAID_STATUSES, PENDING_STATUSES, type StudentBooking } from "@/data/coaching";
import { usePageMeta } from "@/hooks/usePageMeta";
import { durationLabel, euros, formatDateTime, googleCalendarUrl } from "@/lib/coachingTime";

/*
  Retour de Stripe (`success_url`) : `/coaching/reservation/<id>?session_id=…`. La séance est
  relue avec la session (confirmation par relecture si le webhook n'est pas encore arrivé, CA-24),
  puis relue toutes les 3 s pendant une minute tant qu'elle est en attente.
*/
const POLL_MS = 3000;
const POLL_MAX = 20;

export function CoachingBooking() {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const sessionId = params.get("session_id");
  const { t, locale } = useI18n();
  const r = t.coaching.result;
  const { user, authReady } = useAuth();
  const location = useLocation();
  const [booking, setBooking] = useState<StudentBooking | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [polls, setPolls] = useState(0);
  usePageMeta(`${r.recap} - ${t.coaching.nav} - Le Cercle`, undefined, { noindex: true });

  useEffect(() => {
    if (!user) return;
    let active = true;
    fetchMyBooking(id, sessionId).then(
      (data) => active && setBooking(data),
      (failure: unknown) => active && setError(failure instanceof Error ? failure.message : String(failure)),
    );
    return () => {
      active = false;
    };
  }, [id, sessionId, user, polls]);

  const pending = booking && PENDING_STATUSES.includes(booking.status);
  useEffect(() => {
    if (!pending || polls >= POLL_MAX) return;
    const timer = setTimeout(() => setPolls((n) => n + 1), POLL_MS);
    return () => clearTimeout(timer);
  }, [pending, polls]);

  if (!authReady) return <main id="main-content" className="wrap co-page-pad" role="status" />;
  if (!user) return <Navigate to={`/connexion?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;

  const confirmed = booking && PAID_STATUSES.includes(booking.status);
  const details = booking
    ? [booking.offer_title, booking.coach.display_name, booking.coach_contact?.discord, booking.coach_contact?.visio_url].filter(Boolean).join(" · ")
    : "";

  return (
    <main id="main-content" className="wrap co-page-pad">
      <div className="co-narrow">
        {error && (
          <div className="co-result" role="alert">
            <div className="seal fail">
              <X aria-hidden="true" />
            </div>
            <h1>{r.failedTitle}</h1>
            <p>{error}</p>
            <Link className="btn btn-ink" to="/coaching">
              {t.coaching.profile.back}
            </Link>
          </div>
        )}
        {!error && !booking && <div className="co-result skeleton-block" role="status" aria-label={t.loading} />}
        {booking && (
          <div className="co-result" role="status" aria-live="polite">
            {confirmed ? (
              <>
                <div className="seal">
                  <Check aria-hidden="true" />
                </div>
                <h1>{r.confirmedTitle}</h1>
                <p>{r.confirmedBody}</p>
              </>
            ) : pending ? (
              <>
                <div className="seal wait">
                  <Loader2 aria-hidden="true" />
                </div>
                <h1>{r.pendingTitle}</h1>
                <p>{polls >= POLL_MAX ? r.pendingLong : r.pendingBody}</p>
              </>
            ) : (
              <>
                <div className="seal fail">
                  <X aria-hidden="true" />
                </div>
                <h1>{r.failedTitle}</h1>
                <p>{r.failedBody}</p>
              </>
            )}

            <dl className="co-recap">
              <dt>{r.coach}</dt>
              <dd>{booking.coach.display_name}</dd>
              <dt>{t.coaching.booking.stepOffer}</dt>
              <dd>{booking.offer_title}</dd>
              <dt>{t.coaching.booking.date}</dt>
              <dd>{formatDateTime(booking.starts_at, locale)}</dd>
              <dt>{t.coaching.booking.duration}</dt>
              <dd>{durationLabel(booking.duration_minutes, locale)}</dd>
              <dt className="total">{t.coaching.booking.price}</dt>
              <dd className="total">{euros(booking.price_cents, locale)}</dd>
            </dl>

            {confirmed && booking.coach_contact && (
              <div className="co-alert ok" style={{ width: "100%", maxWidth: 440, textAlign: "left" }}>
                <Check aria-hidden="true" />
                <div>
                  <b>{t.coaching.sessions.contact}</b>
                  {booking.coach_contact.discord && <div>Discord : {booking.coach_contact.discord}</div>}
                  {booking.coach_contact.visio_url && (
                    <div>
                      <a href={booking.coach_contact.visio_url} target="_blank" rel="noreferrer noopener" className="underline">
                        {booking.coach_contact.visio_url}
                      </a>
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="actions">
              {confirmed && (
                <>
                  <a className="btn btn-ink" href={icsUrl(booking.id)} download>
                    <Download aria-hidden="true" className="size-4" />
                    {t.coaching.sessions.ics}
                  </a>
                  <a
                    className="btn btn-ghost"
                    href={googleCalendarUrl(`Coaching LoL - ${booking.offer_title}`, booking.starts_at, booking.ends_at, details)}
                    target="_blank"
                    rel="noreferrer noopener"
                  >
                    <CalendarPlus aria-hidden="true" className="size-4" />
                    {t.coaching.sessions.google}
                  </a>
                </>
              )}
              <Link className="btn btn-ghost" to="/coaching/mes-seances">
                {t.coaching.booking.seeSessions}
              </Link>
              {!confirmed && !pending && (
                <Link className="btn btn-ghost" to={`/coaching/${booking.coach.slug}`}>
                  {r.backToCoach}
                </Link>
              )}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
