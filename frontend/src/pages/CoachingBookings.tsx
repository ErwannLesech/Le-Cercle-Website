import { useMemo, useRef, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { CalendarPlus, Video } from "lucide-react";
import { PageHero } from "@/components/da/PageHero";
import { NewsScene } from "@/components/da/scenes";
import { useToast } from "@/components/feedback/Toast";
import { useAuth, useI18n } from "@/contexts/AppProviders";
import {
  OPEN_STATUSES,
  cancelMyBooking,
  fetchMyBookings,
  fetchStudentStatus,
  formatDuration,
  formatTime,
  localizedOffer,
  type Booking,
} from "@/data/coaching";
import { useAsync } from "@/hooks/useAsync";
import { usePageMeta } from "@/hooks/usePageMeta";
import { usePageMotion } from "@/hooks/usePageMotion";
import { downloadIcs } from "@/lib/ics";

const statusClass = (status: Booking["status"]) =>
  status === "confirmed" || status === "completed"
    ? "is-confirmed"
    : status === "pending_coach"
      ? "is-pending"
      : status === "awaiting_guardian" || status === "awaiting_payment"
        ? "is-guardian"
        : "is-cancelled";

/** Séances de l'élève : à venir (annulables) puis passées. */
export function CoachingBookings() {
  const { t, locale } = useI18n();
  const copy = t.coaching.mine;
  const { user, authReady } = useAuth();
  const { notify } = useToast();
  usePageMeta(`${copy.title} - Le Cercle`, undefined, { noindex: true });
  const { data, error, loading, reload } = useAsync(() => (user ? fetchMyBookings() : Promise.resolve(null)), [user?.id]);
  const student = useAsync(() => (user ? fetchStudentStatus() : Promise.resolve(null)), [user?.id]);
  const [busy, setBusy] = useState<string | null>(null);
  const root = useRef<HTMLElement>(null);
  usePageMotion(root, [data?.length]);

  const { upcoming, past } = useMemo(() => {
    const now = Date.now();
    const rows = data ?? [];
    const isUpcoming = (b: Booking) => OPEN_STATUSES.includes(b.status) && new Date(b.ends_at).getTime() > now;
    return {
      upcoming: rows.filter(isUpcoming).sort((a, b) => a.starts_at.localeCompare(b.starts_at)),
      past: rows.filter((b) => !isUpcoming(b)),
    };
  }, [data]);

  if (!authReady)
    return (
      <main id="main-content" className="wrap psec" role="status">
        <p className="notice">{t.loading}</p>
      </main>
    );
  if (!user) return <Navigate to={`/connexion?next=${encodeURIComponent("/coaching/mes-seances")}`} replace />;

  const cancel = async (booking: Booking) => {
    if (!window.confirm(copy.cancelConfirm)) return;
    setBusy(booking.id);
    try {
      await cancelMyBooking(booking.id);
      notify(copy.cancelled);
      reload();
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : copy.error, "error");
    } finally {
      setBusy(null);
    }
  };

  const row = (booking: Booking, canCancel: boolean) => {
    const start = new Date(booking.starts_at);
    const text = localizedOffer(
      { title: booking.offer_title, title_en: booking.offer_title_en, description: null, description_en: null },
      locale,
    );
    return (
      <li key={booking.id} className={`co-booking${canCancel || booking.status === "completed" ? "" : " is-off"}`}>
        <div className="when" aria-hidden="true">
          <small>{new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "fr-FR", { month: "short" }).format(start)}</small>
          <b>{start.getDate()}</b>
        </div>
        <div>
          <h3>
            <span className={`co-status ${statusClass(booking.status)}`}>{copy.status[booking.status] ?? booking.status}</span>
            {text.title}
          </h3>
          <p className="meta">
            <Link to={`/coaching/${booking.coach_slug}`}>{booking.coach_name}</Link> ·{" "}
            {new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "fr-FR", { weekday: "long", day: "numeric", month: "long" }).format(start)}{" "}
            · {formatTime(booking.starts_at, locale)} · {formatDuration(booking.duration_minutes)}
            {booking.status === "cancelled" && booking.cancelled_by && ` · ${copy.cancelledBy[booking.cancelled_by] ?? ""}`}
          </p>
        </div>
        <div className="actions">
          {booking.status === "confirmed" && booking.meeting_url && (
            <a className="btn btn-ink btn-sm" href={booking.meeting_url} target="_blank" rel="noopener noreferrer">
              <Video size={16} aria-hidden="true" /> {copy.join}
            </a>
          )}
          {booking.status === "confirmed" && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() =>
                downloadIcs({
                  id: booking.id,
                  title: `${booking.offer_title} - ${booking.coach_name}`,
                  startsAt: booking.starts_at,
                  endsAt: booking.ends_at,
                  url: booking.meeting_url,
                })
              }
            >
              <CalendarPlus size={16} aria-hidden="true" /> ICS
            </button>
          )}
          {canCancel && (
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy === booking.id} onClick={() => cancel(booking)}>
              {busy === booking.id ? copy.cancelling : copy.cancel}
            </button>
          )}
        </div>
        {booking.session_note && (
          <p className="note">
            <b>{copy.note}</b>
            <br />
            {booking.session_note}
          </p>
        )}
      </li>
    );
  };

  return (
    <main id="main-content" ref={root}>
      <PageHero
        compact
        scene={<NewsScene />}
        breadcrumb={copy.title}
        eyebrow={t.nav.coaching}
        title={copy.title}
        lede={copy.lede}
      />
      <section className="psec wrap" aria-busy={loading}>
        {student.data?.is_coach && (
          <p style={{ marginBottom: 24 }}>
            <Link className="btn btn-ghost btn-sm" to="/coaching/espace">
              {copy.coachSpace}
            </Link>
          </p>
        )}
        {loading && <p className="notice" role="status">{t.loading}</p>}
        {error && (
          <div role="alert" className="notice">
            <p>{copy.error}</p>
            <button type="button" className="btn btn-ghost" onClick={reload}>
              {t.coaching.retry}
            </button>
          </div>
        )}
        {data && data.length === 0 && (
          <div className="notice">
            <p>{copy.empty}</p>
            <Link className="btn btn-ink" to="/coaching">
              {copy.find}
            </Link>
          </div>
        )}
        {upcoming.length > 0 && (
          <>
            <h2 style={{ font: "400 30px var(--display)", margin: "0 0 14px" }}>{copy.upcoming}</h2>
            <ul className="co-list">{upcoming.map((booking) => row(booking, true))}</ul>
          </>
        )}
        {past.length > 0 && (
          <>
            <h2 style={{ font: "400 30px var(--display)", margin: "0 0 14px" }}>{copy.past}</h2>
            <ul className="co-list">{past.map((booking) => row(booking, false))}</ul>
          </>
        )}
      </section>
    </main>
  );
}
