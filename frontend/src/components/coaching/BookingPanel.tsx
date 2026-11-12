import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { CalendarCheck, CircleAlert, ClipboardCheck, Lock, MailCheck } from "lucide-react";
import { BookingCalendar } from "@/components/coaching/BookingCalendar";
import { useToast } from "@/components/feedback/Toast";
import { useAuth, useI18n } from "@/contexts/AppProviders";
import { ApiError } from "@/data/http";
import {
  cancelMyBooking,
  createBooking,
  fetchCalendar,
  fetchMyBooking,
  fetchStudentProfile,
  resumeCheckout,
  type CoachingInfo,
  type PublicCoach,
  type StudentBooking,
  type StudentProfile,
} from "@/data/coaching";
import { ageOn, browserTimeZone, durationLabel, euros, formatDateTime, formatTime } from "@/lib/coachingTime";
import { cn } from "@/lib/utils";

/*
  Panneau « Réserver » du profil (cahier des charges, section 8.1) : 1. offre, 2. calendrier,
  3. récapitulatif, cases à cocher versionnées, paiement. Collé à droite sur ordinateur, en colonne
  sur mobile avec un bouton « Réserver » accroché en bas (section 8.2).
  Sans connexion, choisir un créneau mène à la connexion puis revient sur le même créneau (CA-04).
*/

type Acks = { terms: boolean; sharing: boolean; lol: boolean; withdrawal: boolean; nonRefundable: boolean };
const NO_ACKS: Acks = { terms: false, sharing: false, lol: false, withdrawal: false, nonRefundable: false };

export function BookingPanel({ coach, info }: { coach: PublicCoach; info: CoachingInfo | null }) {
  const { t, locale } = useI18n();
  const b = t.coaching.booking;
  const { user } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const offers = coach.offers;

  const [offerId, setOfferId] = useState<string | null>(() => {
    const wanted = params.get("offre");
    return offers.find((o) => o.id === wanted)?.id ?? (offers.length === 1 ? offers[0].id : null);
  });
  const [selected, setSelected] = useState<string | null>(() => params.get("creneau"));
  // Liste des offres dépliée tant qu'aucune n'est choisie ; repliée ensuite pour laisser la place
  // au calendrier et au récapitulatif (panneau à hauteur d'écran).
  const [offerOpen, setOfferOpen] = useState(offerId === null);
  const [note, setNote] = useState("");
  const [participants, setParticipants] = useState<string[]>([]);
  const [birthDate, setBirthDate] = useState("");
  const [parentEmail, setParentEmail] = useState("");
  const [acks, setAcks] = useState<Acks>(NO_ACKS);
  const [me, setMe] = useState<StudentProfile | null>(null);
  const [needParent, setNeedParent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const [parentSent, setParentSent] = useState<string | null>(null);
  const [cancelled, setCancelled] = useState<StudentBooking | null>(null);
  const recapRef = useRef<HTMLDivElement>(null);
  const calendarRef = useRef<HTMLDivElement>(null);

  const offer = offers.find((o) => o.id === offerId) ?? null;
  const loggedIn = Boolean(user);

  useEffect(() => {
    if (!loggedIn) return setMe(null);
    fetchStudentProfile().then(setMe, () => setMe(null));
  }, [loggedIn]);

  // Retour d'un paiement abandonné (`?annule=<id>`) : le créneau reste gardé jusqu'à expiration.
  const cancelledId = params.get("annule");
  useEffect(() => {
    if (!cancelledId || !loggedIn) return;
    fetchMyBooking(cancelledId).then(
      (booking) => setCancelled(booking.status === "pending_payment" ? booking : null),
      () => setCancelled(null),
    );
  }, [cancelledId, loggedIn]);

  useEffect(() => {
    setParticipants((current) => {
      const size = Math.max(0, (offer?.max_participants ?? 1) - 1);
      return Array.from({ length: size }, (_, i) => current[i] ?? "");
    });
  }, [offer?.max_participants]);

  const start = selected ? new Date(selected) : null;
  const refundDeadline = info?.refund_deadline_hours ?? 24;
  const nonRefundable = start ? start.getTime() - Date.now() < refundDeadline * 3600 * 1000 : false;
  const refundableUntil = start ? new Date(start.getTime() - refundDeadline * 3600 * 1000) : null;
  const birthKnown = me?.birth_date_set ?? false;
  const minorByInput = !birthKnown && birthDate && start ? ageOn(birthDate, start) < 18 : false;
  const consent = me?.consent ?? null;
  const parentFlow = Boolean(consent) || needParent || minorByInput;
  const showParentField = !consent && (needParent || minorByInput);
  const acksOk = acks.terms && acks.sharing && acks.lol && acks.withdrawal && (!nonRefundable || acks.nonRefundable);
  const ready =
    Boolean(offer && start && acksOk) &&
    (birthKnown || Boolean(birthDate)) &&
    (!showParentField || /.+@.+\..+/.test(parentEmail));
  const price = offer ? euros(offer.price_cents, locale) : "";

  const loginUrl = (iso: string | null) => {
    const query = new URLSearchParams();
    if (offerId) query.set("offre", offerId);
    if (iso) query.set("creneau", iso);
    const next = `${location.pathname}?${query}`;
    return `/connexion?next=${encodeURIComponent(next)}`;
  };

  const pick = (iso: string) => {
    setError(null);
    if (!loggedIn) {
      navigate(loginUrl(iso));
      return;
    }
    setSelected(iso);
    setAcks((current) => ({ ...current, nonRefundable: false }));
    // Sur mobile, le récapitulatif est plus bas : on y descend.
    if (window.matchMedia("(max-width: 900px)").matches)
      requestAnimationFrame(() => recapRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!offer || !start || !ready || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const created = await createBooking({
        coach_slug: coach.slug,
        offer_id: offer.id,
        starts_at: start.toISOString(),
        note: note.trim() || undefined,
        participants: participants.map((p) => p.trim()).filter(Boolean),
        accept_terms: acks.terms,
        no_account_sharing: acks.sharing,
        lol_account: acks.lol,
        withdrawal_ack: acks.withdrawal,
        non_refundable_ack: nonRefundable && acks.nonRefundable,
        birth_date: birthKnown ? undefined : birthDate,
        parent_email: showParentField ? parentEmail.trim() : undefined,
      });
      if (created.checkout_url) {
        window.location.assign(created.checkout_url);
        return;
      }
      setParentSent(consent?.parent_email ?? parentEmail.trim());
      setSelected(null);
      setRefreshToken((n) => n + 1);
    } catch (failure) {
      if (failure instanceof ApiError) {
        if (failure.status === 401) return navigate(loginUrl(selected));
        switch (failure.code) {
          case "slot_taken":
          case "student_overlap":
            setError(failure.code === "slot_taken" ? b.slotTaken : failure.message);
            setSelected(null);
            setRefreshToken((n) => n + 1);
            break;
          case "parent_email_required":
            setNeedParent(true);
            setError(failure.message);
            break;
          case "birth_date_required":
            setMe((current) => (current ? { ...current, birth_date_set: false } : current));
            setError(failure.message);
            break;
          default:
            setError(failure.message || b.error);
        }
        // La date de naissance est retenue dès la première saisie : on relit le profil.
        if (loggedIn) fetchStudentProfile().then(setMe, () => undefined);
      } else setError(b.error);
    } finally {
      setSubmitting(false);
    }
  };

  const resume = async () => {
    if (!cancelled) return;
    try {
      const { checkout_url } = await resumeCheckout(cancelled.id);
      window.location.assign(checkout_url);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : b.error);
    }
  };
  const release = async () => {
    if (!cancelled) return;
    try {
      await cancelMyBooking(cancelled.id);
      notify(b.released);
      setCancelled(null);
      params.delete("annule");
      setParams(params, { replace: true });
      setRefreshToken((n) => n + 1);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : b.error);
    }
  };

  const load = useMemo(
    () => (week: string) => fetchCalendar(coach.slug, { week, offerId, tz: browserTimeZone() }),
    [coach.slug, offerId],
  );

  if (!coach.bookable)
    return (
      <aside className="co-panel" aria-labelledby="co-book-title" data-lenis-prevent>
        <header>
          <h2 id="co-book-title">{b.title}</h2>
        </header>
        <div className="co-blocked">
          <CircleAlert aria-hidden="true" />
          <p>{coach.status === "suspended" ? t.coaching.profile.suspended : t.coaching.profile.notReady}</p>
          <Link className="co-btn-sm" to="/coaching">
            {t.coaching.profile.back}
          </Link>
        </div>
      </aside>
    );

  if (parentSent)
    return (
      <aside className="co-panel" aria-labelledby="co-book-title" data-lenis-prevent>
        <header>
          <h2 id="co-book-title">{b.title}</h2>
        </header>
        <div className="co-step">
          <div className="co-alert ok" role="status">
            <MailCheck aria-hidden="true" />
            <div>
              <b>{b.parentSent}</b>
              {b.parentSentBody(parentSent)}
              <div className="actions">
                <Link className="co-btn-sm" to="/coaching/mes-seances">
                  {b.seeSessions}
                </Link>
              </div>
            </div>
          </div>
        </div>
      </aside>
    );

  return (
    <>
      <aside className="co-panel" aria-labelledby="co-book-title" data-lenis-prevent>
        <header>
          <h2 id="co-book-title">{b.title}</h2>
          {offer && <span className="co-badge">{price}</span>}
        </header>

        {cancelled && (
          <div className="co-step">
            <div className="co-alert" role="status">
              <CircleAlert aria-hidden="true" />
              <div>
                <b>{b.cancelledBanner}</b>
                {cancelled.hold_expires_at && b.cancelledHold(formatTime(cancelled.hold_expires_at, locale))}
                <div className="actions">
                  <button type="button" className="co-btn-sm accent" onClick={resume}>
                    {b.resume}
                  </button>
                  <button type="button" className="co-btn-sm" onClick={release}>
                    {b.release}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        <section className={cn("co-step", offer && "done")} aria-labelledby="co-step-offer">
          <h3 id="co-step-offer">
            <i>1</i>
            {b.stepOffer}
          </h3>
          <div className="co-offer-choice" role="radiogroup" aria-labelledby="co-step-offer">
            {(offerOpen || !offer ? offers : [offer]).map((item) => (
              <label key={item.id}>
                <input
                  type="radio"
                  name="offer"
                  value={item.id}
                  checked={offerId === item.id}
                  onChange={() => {
                    setOfferId(item.id);
                    setSelected(null);
                    setError(null);
                    setOfferOpen(false);
                  }}
                />
                <span>
                  <b>{item.title}</b>
                  <small>
                    {durationLabel(item.duration_minutes, locale)} · {t.coaching.sessionTypes[item.session_type]}
                    {item.max_participants > 1 ? ` · ${t.coaching.profile.participants(item.max_participants)}` : ""}
                  </small>
                </span>
                <span className="price">{euros(item.price_cents, locale)}</span>
              </label>
            ))}
          </div>
          {offer && !offerOpen && offers.length > 1 && (
            <button type="button" className="co-btn-sm co-change-offer" onClick={() => setOfferOpen(true)}>
              {b.changeOffer(offers.length)}
            </button>
          )}
        </section>

        <section ref={calendarRef} className={cn("co-step", start && "done")} aria-labelledby="co-step-slot" id="co-calendar">
          <h3 id="co-step-slot">
            <i>2</i>
            {b.stepSlot}
          </h3>
          {offer ? (
            <BookingCalendar
              load={load}
              reloadKey={offerId ?? ""}
              durationMinutes={offer.duration_minutes}
              selected={selected}
              onSelect={pick}
              nextSlot={coach.next_slot}
              refreshToken={refreshToken}
            />
          ) : (
            <p className="hint">{b.chooseOffer}</p>
          )}
        </section>

        <section ref={recapRef} className="co-step" aria-labelledby="co-step-recap" id="co-recap">
          <h3 id="co-step-recap">
            <i>3</i>
            {b.stepRecap}
          </h3>
          {coach.prerequisites && offer && (
            <div className="co-prereq small">
              <ClipboardCheck aria-hidden="true" />
              <p>
                <b>{t.coaching.profile.prerequisites}</b>
                {coach.prerequisites}
              </p>
            </div>
          )}
          {error && (
            <div className="co-alert" role="alert">
              <CircleAlert aria-hidden="true" />
              <div>{error}</div>
            </div>
          )}
          {!offer || !start ? (
            <p className="hint">{offer ? b.chooseSlot : b.chooseOffer}</p>
          ) : !loggedIn ? (
            <Link className="btn btn-ink co-pay" to={loginUrl(selected)}>
              {b.login}
            </Link>
          ) : (
            <form onSubmit={submit} className="co-form">
              <dl className="co-recap">
                <dt>{b.date}</dt>
                <dd>{formatDateTime(start, locale)}</dd>
                <dt>{b.duration}</dt>
                <dd>{durationLabel(offer.duration_minutes, locale)}</dd>
                <dt className="total">{b.price}</dt>
                <dd className="total">{price}</dd>
              </dl>
              {refundableUntil && !nonRefundable && (
                <p className="hint">{b.refundRule(formatDateTime(refundableUntil, locale))}</p>
              )}

              <label className="co-field">
                {b.note}
                <textarea value={note} maxLength={1000} placeholder={b.notePlaceholder} onChange={(e) => setNote(e.target.value)} />
              </label>

              {participants.length > 0 && (
                <fieldset className="co-checks">
                  <legend className="co-legend-title">{b.participantsLabel(participants.length)}</legend>
                  {participants.map((value, index) => (
                    <input
                      key={index}
                      className="co-input"
                      value={value}
                      maxLength={64}
                      placeholder={b.participantPlaceholder(index + 1)}
                      aria-label={b.participantPlaceholder(index + 1)}
                      onChange={(e) => setParticipants((list) => list.map((p, i) => (i === index ? e.target.value : p)))}
                    />
                  ))}
                </fieldset>
              )}

              {!birthKnown && (
                <label className="co-field">
                  {b.birthDate}
                  <input type="date" required value={birthDate} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setBirthDate(e.target.value)} />
                  <small>{b.birthHint}</small>
                </label>
              )}
              {consent && (
                <div className="co-alert info">
                  <MailCheck aria-hidden="true" />
                  <div>{b.consentKnown(consent.parent_email, formatDateTime(consent.valid_until, locale, { day: "numeric", month: "long", year: "numeric" }))}</div>
                </div>
              )}
              {showParentField && (
                <label className="co-field">
                  {b.parentEmail}
                  <input type="email" required autoComplete="off" value={parentEmail} onChange={(e) => setParentEmail(e.target.value)} />
                  <small>{b.parentHint}</small>
                </label>
              )}

              <fieldset className="co-checks">
                <legend className="sr-only">{b.stepRecap}</legend>
                <label className="co-check">
                  <input type="checkbox" checked={acks.terms} onChange={(e) => setAcks({ ...acks, terms: e.target.checked })} />
                  <span>
                    {b.ackTerms} ·{" "}
                    <Link to="/cgv-coaching" target="_blank" rel="noopener">
                      {b.termsLink}
                    </Link>
                  </span>
                </label>
                <label className="co-check">
                  <input type="checkbox" checked={acks.sharing} onChange={(e) => setAcks({ ...acks, sharing: e.target.checked })} />
                  <span>{b.ackSharing}</span>
                </label>
                <label className="co-check">
                  <input type="checkbox" checked={acks.lol} onChange={(e) => setAcks({ ...acks, lol: e.target.checked })} />
                  <span>{b.ackLol}</span>
                </label>
                <label className="co-check">
                  <input type="checkbox" checked={acks.withdrawal} onChange={(e) => setAcks({ ...acks, withdrawal: e.target.checked })} />
                  <span>{b.ackWithdrawal}</span>
                </label>
                {nonRefundable && (
                  <label className="co-check strong">
                    <input type="checkbox" checked={acks.nonRefundable} onChange={(e) => setAcks({ ...acks, nonRefundable: e.target.checked })} />
                    <span>
                      {b.ackNonRefundable}
                      <br />
                      <small>{b.nonRefundableWhy(refundDeadline)}</small>
                    </span>
                  </label>
                )}
              </fieldset>

              <button type="submit" className="btn btn-accent co-pay" disabled={!ready || submitting}>
                {parentFlow ? <MailCheck aria-hidden="true" /> : <CalendarCheck aria-hidden="true" />}
                {submitting ? b.paying : parentFlow ? b.sendRequest : b.pay(price)}
              </button>
              <p className="co-secure">
                <Lock aria-hidden="true" />
                {b.secure}
                {!parentFlow && info ? ` ${b.holdNotice(info.hold_minutes)}` : ""}
              </p>
            </form>
          )}
        </section>
      </aside>

      <div className="co-mobile-cta">
        <span className="what">
          {offer && start ? `${offer.title} · ${formatDateTime(start, locale, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : offer ? b.chooseSlot : b.chooseOffer}
        </span>
        <button
          type="button"
          className="btn btn-accent"
          onClick={() => {
            const target = offer && start ? recapRef.current : calendarRef.current;
            target?.scrollIntoView({ behavior: "smooth", block: "start" });
            if (offer && start && ready) void submit();
          }}
        >
          {b.mobileCta(offer ? price : "")}
        </button>
      </div>
    </>
  );
}
