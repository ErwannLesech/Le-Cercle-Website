import { useMemo, useRef, useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { CalendarPlus, CircleAlert, Download, Flag, MessageSquareText } from "lucide-react";
import { PageHero } from "@/components/da/PageHero";
import { CoachingScene } from "@/components/da/scenes";
import { useToast } from "@/components/feedback/Toast";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth, useI18n } from "@/contexts/AppProviders";
import { ApiError } from "@/data/http";
import {
  cancelMyBooking,
  fetchMyBookings,
  icsUrl,
  PAID_STATUSES,
  PENDING_STATUSES,
  reportCoachNoShow,
  resumeCheckout,
  type StudentBooking,
} from "@/data/coaching";
import { useAsync } from "@/hooks/useAsync";
import { usePageMeta } from "@/hooks/usePageMeta";
import { usePageMotion } from "@/hooks/usePageMotion";
import { durationLabel, euros, formatDateTime, formatDay, formatTime, googleCalendarUrl } from "@/lib/coachingTime";
import { initialsOf } from "@/lib/format";
import { statusTone } from "@/lib/coachingTime";
import { cn } from "@/lib/utils";
import { NotFound } from "@/pages/NotFound";

/* « Mes séances » (cahier des charges, section 3) : à venir, passées, annulation, compte rendu. */

const NO_SHOW_REPORT_DAYS = 7;


export function MySessions() {
  const { t } = useI18n();
  const s = t.coaching.sessions;
  const { user, authReady } = useAuth();
  const location = useLocation();
  usePageMeta(`${s.title} - Le Cercle`, undefined, { noindex: true });
  const root = useRef<HTMLElement>(null);
  usePageMotion(root);

  if (!authReady) return <main id="main-content" className="wrap co-page-pad" role="status" />;
  if (!user) return <Navigate to={`/connexion?next=${encodeURIComponent(location.pathname)}`} replace />;
  if (!user.coachingAccess) return <NotFound />;

  return (
    <main id="main-content" ref={root}>
      <PageHero compact scene={<CoachingScene />} breadcrumb={s.title} eyebrow={s.eyebrow} title={s.title} lede={s.lede} />
      <section className="psec wrap">
        <SessionsList />
      </section>
    </main>
  );
}

function SessionsList() {
  const { t } = useI18n();
  const s = t.coaching.sessions;
  const { data, error, loading, reload } = useAsync(fetchMyBookings, []);
  const [tab, setTab] = useState<"upcoming" | "past">("upcoming");
  const [toCancel, setToCancel] = useState<StudentBooking | null>(null);

  const [upcoming, past] = useMemo(() => {
    const now = Date.now();
    const rows = data ?? [];
    const isUpcoming = (b: StudentBooking) =>
      (b.status === "confirmed" || PENDING_STATUSES.includes(b.status)) && new Date(b.ends_at).getTime() > now;
    return [
      rows.filter(isUpcoming).sort((a, b) => a.starts_at.localeCompare(b.starts_at)),
      rows.filter((b) => !isUpcoming(b)),
    ];
  }, [data]);
  const list = tab === "upcoming" ? upcoming : past;

  if (error instanceof ApiError && error.status === 404) return <NotFound />;

  return (
    <>
      <div className="co-tabs" role="tablist" aria-label={s.title}>
        {(["upcoming", "past"] as const).map((key) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}>
            {s[key]} <span className="count">{(key === "upcoming" ? upcoming : past).length}</span>
          </button>
        ))}
      </div>
      {loading && <div className="skeleton-block" role="status" aria-label={t.loading} />}
      {error && !(error instanceof ApiError && error.status === 404) && (
        <div role="alert" className="notice">
          <p>{s.error}</p>
          <button type="button" className="btn btn-ghost" onClick={reload}>
            {t.coaching.list.retry}
          </button>
        </div>
      )}
      {data && list.length === 0 && (
        <div className="notice">
          <p>{tab === "upcoming" ? s.emptyUpcoming : s.emptyPast}</p>
          <Link className="btn btn-ink" to="/coaching">
            {s.findCoach}
          </Link>
        </div>
      )}
      <div className="co-sessions" role="tabpanel">
        {list.map((booking) => (
          <SessionCard key={booking.id} booking={booking} onCancel={() => setToCancel(booking)} onChange={reload} />
        ))}
      </div>
      <CancelDialog booking={toCancel} onClose={() => setToCancel(null)} onDone={reload} />
    </>
  );
}

function SessionCard({ booking, onCancel, onChange }: { booking: StudentBooking; onCancel: () => void; onChange: () => void }) {
  const { t, locale } = useI18n();
  const s = t.coaching.sessions;
  const { notify } = useToast();
  const start = new Date(booking.starts_at);
  const now = Date.now();
  const paid = PAID_STATUSES.includes(booking.status);
  const canCancel = (booking.status === "confirmed" && start.getTime() > now) || booking.status === "pending_payment";
  const canReport =
    (booking.status === "confirmed" || booking.status === "completed") &&
    start.getTime() < now &&
    now - start.getTime() < NO_SHOW_REPORT_DAYS * 86400000 &&
    !booking.no_show_reported_at;
  const details = [booking.offer_title, booking.coach.display_name, booking.coach_contact?.discord, booking.coach_contact?.visio_url].filter(Boolean).join(" · ");

  const report = async () => {
    try {
      await reportCoachNoShow(booking.id);
      notify(s.reportNoShowDone);
      onChange();
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : String(failure), "error");
    }
  };
  const resume = async () => {
    try {
      const { checkout_url } = await resumeCheckout(booking.id);
      window.location.assign(checkout_url);
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : String(failure), "error");
    }
  };

  return (
    <article className={cn("co-session", !paid && !PENDING_STATUSES.includes(booking.status) && "muted")}>
      <div className="when">
        <span>{formatDay(start, locale, { weekday: "short" }).replace(".", "")}</span>
        <b>{start.getDate()}</b>
        <span>{formatDay(start, locale, { month: "short" }).replace(".", "")}</span>
        <small>{formatTime(start, locale)}</small>
      </div>
      <div className="main">
        <h3>{booking.offer_title}</h3>
        <Link to={`/coaching/${booking.coach.slug}`} className="who">
          {booking.coach.photo_url ? <img src={booking.coach.photo_url} alt="" /> : <span className="ini">{initialsOf(booking.coach.display_name)}</span>}
          {booking.coach.display_name} · {durationLabel(booking.duration_minutes, locale)}
        </Link>
        {booking.status === "pending_parent" && booking.hold_expires_at && (
          <p className="co-fineprint" style={{ margin: 0 }}>
            {s.waitingParent(formatDateTime(booking.hold_expires_at, locale))}
          </p>
        )}
        {booking.status === "pending_payment" && booking.hold_expires_at && booking.payer_kind === "student" && (
          <p className="co-fineprint" style={{ margin: 0 }}>
            {s.waitingPayment(formatTime(booking.hold_expires_at, locale))}
          </p>
        )}
        {booking.coach_contact && booking.status === "confirmed" && (
          <div className="contact">
            <b>{s.contact}</b>
            {booking.coach_contact.discord && <span>Discord : {booking.coach_contact.discord}</span>}
            {booking.coach_contact.visio_url && (
              <a href={booking.coach_contact.visio_url} target="_blank" rel="noreferrer noopener" className="underline">
                {booking.coach_contact.visio_url}
              </a>
            )}
          </div>
        )}
        {booking.student_note && (
          <p className="co-fineprint" style={{ margin: 0 }}>
            <MessageSquareText aria-hidden="true" className="inline size-4 align-[-3px]" /> {s.note} : {booking.student_note}
          </p>
        )}
        {booking.coach_report && (
          <div>
            <p className="eyebrow" style={{ marginBottom: 6 }}>
              {s.report}
            </p>
            <p className="report">{booking.coach_report}</p>
          </div>
        )}
        {booking.no_show_reported_at && booking.status !== "no_show_coach" && (
          <p className="co-fineprint" style={{ margin: 0 }}>
            <CircleAlert aria-hidden="true" className="inline size-4 align-[-3px]" /> {s.reported}
          </p>
        )}
        <div className="actions">
          {booking.status === "confirmed" && (
            <>
              <a className="co-btn-sm" href={icsUrl(booking.id)} download>
                <Download aria-hidden="true" />
                {s.ics}
              </a>
              <a
                className="co-btn-sm"
                href={googleCalendarUrl(`Coaching LoL - ${booking.offer_title}`, booking.starts_at, booking.ends_at, details)}
                target="_blank"
                rel="noreferrer noopener"
              >
                <CalendarPlus aria-hidden="true" />
                {s.google}
              </a>
            </>
          )}
          {booking.status === "pending_payment" && booking.payer_kind === "student" && (
            <button type="button" className="co-btn-sm accent" onClick={resume}>
              {t.coaching.booking.resume}
            </button>
          )}
          {canCancel && (
            <button type="button" className="co-btn-sm" onClick={onCancel}>
              {booking.status === "pending_payment" ? t.coaching.booking.release : s.cancel}
            </button>
          )}
          {canReport && (
            <button type="button" className="co-btn-sm" onClick={report}>
              <Flag aria-hidden="true" />
              {s.reportNoShow}
            </button>
          )}
        </div>
      </div>
      <div className="side">
        <span className={cn("co-status", statusTone(booking.status))}>{t.coaching.status[booking.status]}</span>
        <span className="price">{euros(booking.price_cents, locale)}</span>
        {booking.amount_refunded_cents > 0 && <small>{s.refunded(euros(booking.amount_refunded_cents, locale))}</small>}
      </div>
    </article>
  );
}

function CancelDialog({ booking, onClose, onDone }: { booking: StudentBooking | null; onClose: () => void; onDone: () => void }) {
  const { t, locale } = useI18n();
  const s = t.coaching.sessions;
  const { notify } = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = booking ? PENDING_STATUSES.includes(booking.status) : false;
  const refundable = booking ? Date.now() <= new Date(booking.refundable_until).getTime() : false;

  const confirm = async () => {
    if (!booking) return;
    setBusy(true);
    setError(null);
    try {
      await cancelMyBooking(booking.id);
      notify(pending ? t.coaching.booking.released : s.cancelled);
      onDone();
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={booking !== null} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{pending ? t.coaching.booking.release : s.cancelTitle}</DialogTitle>
          {booking && (
            <DialogDescription>
              {booking.offer_title} · {booking.coach.display_name} · {formatDateTime(booking.starts_at, locale)}
            </DialogDescription>
          )}
        </DialogHeader>
        {booking && !pending && (
          <div className={cn("co-alert", refundable ? "ok" : "")} role={refundable ? undefined : "alert"}>
            <CircleAlert aria-hidden="true" />
            <div>{refundable ? s.cancelRefund(euros(booking.price_cents - booking.amount_refunded_cents, locale)) : s.cancelNoRefund}</div>
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-primary">
            {error}
          </p>
        )}
        <DialogFooter className="gap-2 sm:gap-0">
          <button type="button" className="co-btn-sm" onClick={onClose} disabled={busy}>
            {s.keep}
          </button>
          <button type="button" className="co-btn-sm accent" onClick={confirm} disabled={busy}>
            {pending ? t.coaching.booking.release : s.confirmCancel}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
