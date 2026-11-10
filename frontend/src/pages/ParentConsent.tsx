import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Check, CircleAlert, CreditCard, Lock, ShieldCheck } from "lucide-react";
import { useI18n } from "@/contexts/AppProviders";
import { ApiError } from "@/data/http";
import { acceptConsent, consentCheckout, fetchConsent, syncConsent, type ConsentView } from "@/data/coaching";
import { usePageMeta } from "@/hooks/usePageMeta";
import { durationLabel, euros, formatDateTime } from "@/lib/coachingTime";

/*
  Lien personnel envoyé au représentant légal d'un élève mineur : `/coaching/accord/<jeton>`
  (cahier des charges, section 7.4). Aucun compte : le jeton suffit. Ouvrir la page ne vaut JAMAIS
  accord : il faut cocher puis cliquer. Le paiement peut être relancé tant que la garde de 48 h court.
*/
export function ParentConsent() {
  const { token = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const { t, locale } = useI18n();
  const p = t.coaching.parent;
  usePageMeta(`${p.title} - Le Cercle`, undefined, { noindex: true });
  const [view, setView] = useState<ConsentView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const sessionId = params.get("session_id");
  const cancelled = params.get("annule") === "1";

  useEffect(() => {
    let active = true;
    const load = sessionId ? syncConsent(token, sessionId) : fetchConsent(token);
    load.then(
      (data) => {
        if (!active) return;
        setView(data);
        if (sessionId) {
          params.delete("session_id");
          setParams(params, { replace: true });
        }
      },
      (failure: unknown) => active && setError(failure instanceof ApiError && failure.status === 404 ? p.invalid : failure instanceof Error ? failure.message : String(failure)),
    );
    return () => {
      active = false;
    };
    // Une seule lecture par jeton (le paramètre de retour est retiré ensuite).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const accept = async () => {
    setBusy(true);
    setError(null);
    try {
      setView(await acceptConsent(token));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  };
  const pay = async () => {
    setBusy(true);
    setError(null);
    try {
      const { checkout_url } = await consentCheckout(token);
      window.location.assign(checkout_url);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      setBusy(false);
    }
  };

  const consentOk = Boolean(view?.consent_valid_until);
  const confirmed = view && ["confirmed", "completed"].includes(view.status);
  const pending = view && ["pending_parent", "pending_payment"].includes(view.status) && !view.expired;
  const fmtDay = (iso: string) => formatDateTime(iso, locale, { day: "numeric", month: "long", year: "numeric" });

  return (
    <main id="main-content" className="wrap co-page-pad">
      <div className="co-narrow">
        <p className="eyebrow">{p.eyebrow}</p>
        <h1 className="display" style={{ fontSize: "clamp(48px,7vw,88px)", margin: "10px 0 24px" }}>
          {p.title}
        </h1>

        {!view && !error && <div className="skeleton-block" role="status" aria-label={t.loading} />}
        {error && !view && (
          <div className="co-alert" role="alert">
            <CircleAlert aria-hidden="true" />
            <div>{error}</div>
          </div>
        )}

        {view && (
          <div className="co-panel" style={{ position: "static" }}>
            <div className="co-step">
              <p style={{ margin: 0, fontSize: 17, lineHeight: 1.6 }}>
                {consentOk && !view.accepted_at
                  ? p.knownIntro(view.student_name, fmtDay(view.consent_valid_until!))
                  : p.intro(view.student_name)}
              </p>
              <dl className="co-recap">
                <dt>{p.student}</dt>
                <dd>{view.student_name}</dd>
                <dt>{p.coach}</dt>
                <dd>{view.coach.display_name}</dd>
                <dt>{p.session}</dt>
                <dd>
                  {view.offer_title} · {durationLabel(view.duration_minutes, locale)}
                </dd>
                <dt>{p.date}</dt>
                <dd>{formatDateTime(view.starts_at, locale)}</dd>
                <dt className="total">{p.price}</dt>
                <dd className="total">{euros(view.price_cents, locale)}</dd>
              </dl>
              <div className="co-alert info">
                <ShieldCheck aria-hidden="true" />
                <div>
                  <b>{p.policy}</b>
                  {p.policyBody(view.refund_deadline_hours, formatDateTime(view.refundable_until, locale))}{" "}
                  <Link to="/cgv-coaching" target="_blank" rel="noopener" className="underline">
                    {p.terms}
                  </Link>
                </div>
              </div>
            </div>

            <div className="co-step">
              {error && (
                <div className="co-alert" role="alert">
                  <CircleAlert aria-hidden="true" />
                  <div>{error}</div>
                </div>
              )}
              {confirmed ? (
                <div className="co-alert ok" role="status">
                  <Check aria-hidden="true" />
                  <div>{p.confirmed}</div>
                </div>
              ) : !pending ? (
                <div className="co-alert" role="status">
                  <CircleAlert aria-hidden="true" />
                  <div>{view.expired || view.status === "expired" ? p.expired : p.notPending}</div>
                </div>
              ) : (
                <>
                  {cancelled && (
                    <div className="co-alert">
                      <CircleAlert aria-hidden="true" />
                      <div>{p.cancelled}</div>
                    </div>
                  )}
                  {consentOk ? (
                    <div className="co-alert ok">
                      <Check aria-hidden="true" />
                      <div>{p.accepted(formatDateTime(view.accepted_at ?? view.consent_valid_until!, locale))}</div>
                    </div>
                  ) : (
                    <>
                      <label className="co-check strong">
                        <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
                        <span>{p.check}</span>
                      </label>
                      <button type="button" className="btn btn-ink co-pay" disabled={!checked || busy} onClick={accept}>
                        <ShieldCheck aria-hidden="true" />
                        {p.accept}
                      </button>
                    </>
                  )}
                  <button type="button" className="btn btn-accent co-pay" disabled={!consentOk || busy} onClick={pay}>
                    <CreditCard aria-hidden="true" />
                    {p.pay(euros(view.price_cents, locale))}
                  </button>
                  <p className="co-secure">
                    <Lock aria-hidden="true" />
                    {t.coaching.booking.secure} {p.expiresAt(formatDateTime(view.expires_at, locale))}
                  </p>
                </>
              )}
              <p className="co-fineprint" style={{ marginTop: 4 }}>
                {p.privacy}{" "}
                <Link to="/confidentialite" className="underline">
                  {t.legalLinks[2]}
                </Link>
              </p>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
