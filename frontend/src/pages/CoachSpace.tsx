import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useLocation, useSearchParams } from "react-router-dom";
import { CheckCircle2, CircleAlert, CreditCard, ExternalLink, Loader2, ShieldAlert, UserRound } from "lucide-react";
import { CalendarTab } from "@/components/coaching/space/CalendarTab";
import { OffersTab } from "@/components/coaching/space/OffersTab";
import { ProfileTab } from "@/components/coaching/space/ProfileTab";
import { PageHero } from "@/components/da/PageHero";
import { CoachingScene } from "@/components/da/scenes";
import { useToast } from "@/components/feedback/Toast";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AppProviders";
import {
  coachCancelBooking,
  coachCloseBooking,
  coachSaveReport,
  fetchCoachBookings,
  fetchCoachPayments,
  fetchCoachSpace,
  fetchCoachStats,
  stripeDashboard,
  stripeOnboarding,
  stripeRefresh,
  type CoachBooking,
  type CoachSpaceData,
} from "@/data/coaching";
import { useAsync } from "@/hooks/useAsync";
import { usePageMeta } from "@/hooks/usePageMeta";
import { durationLabel, euros, formatDateTime, formatDay, formatTime, statusTone } from "@/lib/coachingTime";
import { initialsOf } from "@/lib/format";
import { cn } from "@/lib/utils";

/*
  Espace coach (cahier des charges, section 8.3), en français : bandeau d'état (brouillon, en
  attente, actif, suspendu) avec ce qui manque, puis six onglets. L'onglet est dans l'adresse
  (`?onglet=…`) : le retour de Stripe ramène directement sur « Paiements ».
*/

type Tab = "seances" | "calendrier" | "offres" | "profil" | "paiements" | "statistiques";
const TABS: [Tab, string][] = [
  ["seances", "Séances"],
  ["calendrier", "Calendrier"],
  ["offres", "Offres"],
  ["profil", "Profil"],
  ["paiements", "Paiements"],
  ["statistiques", "Statistiques"],
];
const STATUS_LABEL = { draft: "Brouillon", pending: "En attente de validation", active: "Actif", suspended: "Suspendu" } as const;
const STATUS_TEXT = {
  draft: "Ton profil n’est pas encore visible. Complète-le puis demande la validation.",
  pending: "L’équipe du Cercle relit ton profil. Tu peux continuer à le compléter.",
  active: "Ton profil est publié.",
  suspended: "Ton profil est suspendu : il n’accepte plus de réservation. Contacte l’équipe du Cercle.",
} as const;
const MISSING: Record<string, [string, Tab]> = {
  profile: ["Présentation et photo", "profil"],
  siret: ["SIRET", "profil"],
  contact: ["Discord ou lien de visio", "profil"],
  stripe: ["Inscription Stripe", "paiements"],
  stripe_review: ["Vérification Stripe en cours", "paiements"],
  offers: ["Une offre active", "offres"],
  availability: ["Tes disponibilités à venir", "calendrier"],
};

export function CoachSpace() {
  const { user, authReady } = useAuth();
  const location = useLocation();
  usePageMeta("Espace coach - Le Cercle", undefined, { noindex: true });
  if (!authReady) return <main id="main-content" className="wrap co-page-pad" role="status" />;
  if (!user) return <Navigate to={`/connexion?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (!user.isCoach)
    return (
      <main id="main-content" className="wrap co-page-pad">
        <div className="notice">
          <p>Cet espace est réservé aux coachs du Cercle.</p>
          <Link className="btn btn-ghost" to="/recrutement?role=coach">
            Devenir coach
          </Link>
        </div>
      </main>
    );
  return <Space />;
}

function Space() {
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find(([key]) => key === params.get("onglet"))?.[0] ?? "seances") as Tab;
  const { data, error, loading, reload } = useAsync(fetchCoachSpace, []);
  const [space, setSpace] = useState<CoachSpaceData | null>(null);
  const current = space ?? data;
  const root = useRef<HTMLElement>(null);
  useEffect(() => setSpace(null), [data]);

  const go = (next: Tab) => {
    params.set("onglet", next);
    params.delete("stripe");
    setParams(params, { replace: true });
  };

  return (
    <main id="main-content" ref={root}>
      <PageHero compact scene={<CoachingScene />} breadcrumb="Espace coach" eyebrow="Coaching" title="Espace coach" lede="Ton profil, ton agenda, tes séances et tes paiements." />
      <section className="psec wrap" style={{ paddingTop: 48 }}>
        {loading && !current && <div className="skeleton-block" role="status" aria-label="Chargement" />}
        {error && (
          <div role="alert" className="notice">
            <p>Impossible de charger ton espace.</p>
            <button type="button" className="btn btn-ghost" onClick={reload}>
              Réessayer
            </button>
          </div>
        )}
        {current && (
          <>
            <StatusBanner space={current} onGo={go} />
            <div className="co-tabs" role="tablist" aria-label="Espace coach">
              {TABS.map(([key, label]) => (
                <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => go(key)}>
                  {label}
                </button>
              ))}
            </div>
            <div role="tabpanel">
              {tab === "seances" && <SessionsTab />}
              {tab === "calendrier" && <CalendarTab offers={current.offers} />}
              {tab === "offres" && <OffersTab space={current} onChange={reload} />}
              {tab === "profil" && <ProfileTab space={current} onChange={setSpace} />}
              {tab === "paiements" && <PaymentsTab space={current} onChange={setSpace} />}
              {tab === "statistiques" && <StatsTab />}
            </div>
          </>
        )}
      </section>
    </main>
  );
}

function StatusBanner({ space, onGo }: { space: CoachSpaceData; onGo: (tab: Tab) => void }) {
  const { coach } = space;
  const Icon = coach.status === "active" && space.bookable ? CheckCircle2 : coach.status === "suspended" ? ShieldAlert : CircleAlert;
  return (
    <div className={cn("cs-banner", coach.status)} role="status">
      <Icon aria-hidden="true" className="size-8" />
      <div>
        <b>{STATUS_LABEL[coach.status]}</b>
        <p>
          {STATUS_TEXT[coach.status]}
          {coach.status === "active" && !space.bookable && " Il n’est pas encore réservable : il manque ci-dessous."}
          {coach.status === "active" && space.bookable && " Les élèves peuvent réserver."}
        </p>
        {coach.missing.length > 0 && (
          <div className="missing">
            {coach.missing.map((key) => (
              <button key={key} type="button" onClick={() => onGo(MISSING[key]?.[1] ?? "profil")}>
                {MISSING[key]?.[0] ?? key} →
              </button>
            ))}
          </div>
        )}
      </div>
      <span className={cn("co-status", space.bookable ? "ok" : "warn")}>{space.bookable ? "Réservable" : "Non réservable"}</span>
    </div>
  );
}

// --- Séances -----------------------------------------------------------------------------------

function SessionsTab() {
  const [scope, setScope] = useState<"upcoming" | "past">("upcoming");
  const { data, error, loading, reload } = useAsync(() => fetchCoachBookings(scope), [scope]);
  const [toCancel, setToCancel] = useState<CoachBooking | null>(null);
  const now = Date.now();
  const toClose = (data ?? []).filter((b) => b.status === "confirmed" && new Date(b.starts_at).getTime() < now);
  const rows = scope === "upcoming" ? (data ?? []).filter((b) => !toClose.includes(b)) : data ?? [];

  return (
    <div className="cs-panel">
      <div className="cs-sub-tabs">
        <button type="button" className="cs-chip" aria-pressed={scope === "upcoming"} onClick={() => setScope("upcoming")}>
          À venir
        </button>
        <button type="button" className="cs-chip" aria-pressed={scope === "past"} onClick={() => setScope("past")}>
          Passées et annulées
        </button>
      </div>
      {loading && <div className="skeleton-block" role="status" aria-label="Chargement" />}
      {error && (
        <div className="co-alert" role="alert">
          <div>Impossible de charger tes séances.</div>
        </div>
      )}
      {scope === "upcoming" && toClose.length > 0 && (
        <section className="cs-box">
          <header>
            <div>
              <h2>À clôturer</h2>
              <p className="lead">Séances commencées : indique si elles ont eu lieu et laisse un compte rendu à ton élève.</p>
            </div>
          </header>
          <div className="co-sessions">
            {toClose.map((b) => (
              <CoachSessionCard key={b.id} booking={b} onChange={reload} onCancel={() => setToCancel(b)} />
            ))}
          </div>
        </section>
      )}
      {data && rows.length === 0 && toClose.length === 0 && (
        <p className="notice">{scope === "upcoming" ? "Aucune séance à venir pour l’instant." : "Aucune séance passée."}</p>
      )}
      <div className="co-sessions">
        {rows.map((b) => (
          <CoachSessionCard key={b.id} booking={b} onChange={reload} onCancel={() => setToCancel(b)} />
        ))}
      </div>
      <CoachCancelDialog booking={toCancel} onClose={() => setToCancel(null)} onDone={reload} />
    </div>
  );
}

function CoachSessionCard({ booking, onChange, onCancel }: { booking: CoachBooking; onChange: () => void; onCancel: () => void }) {
  const { notify } = useToast();
  const start = new Date(booking.starts_at);
  const started = start.getTime() < Date.now();
  const [report, setReport] = useState(booking.coach_report ?? "");
  const [busy, setBusy] = useState(false);
  const closable = booking.status === "confirmed" && started;
  const reportable = ["completed", "no_show_student"].includes(booking.status);

  const act = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await action();
      notify(done);
      onChange();
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "Action impossible.", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="co-session">
      <div className="when">
        <span>{formatDay(start, "fr", { weekday: "short" }).replace(".", "")}</span>
        <b>{start.getDate()}</b>
        <span>{formatDay(start, "fr", { month: "short" }).replace(".", "")}</span>
        <small>{formatTime(start)}</small>
      </div>
      <div className="main">
        <h3>{booking.offer_title}</h3>
        <div className="who">
          {booking.student.avatar_url ? <img src={booking.student.avatar_url} alt="" /> : <span className="ini">{initialsOf(booking.student.display_name)}</span>}
          {booking.student.display_name} · {durationLabel(booking.duration_minutes)}
          {booking.minor && <span className="co-status warn">Élève mineur</span>}
        </div>
        {booking.minor && booking.status === "confirmed" && (
          <p className="co-fineprint" style={{ margin: 0 }}>
            Élève mineur : utilise un canal traçable (salon Discord, visio), jamais un échange privé non traçable.
          </p>
        )}
        {booking.participants.length > 0 && <p className="co-fineprint" style={{ margin: 0 }}>Avec : {booking.participants.join(", ")}</p>}
        {booking.student_note && <p className="report">{booking.student_note}</p>}
        {booking.no_show_reported_at && booking.status !== "no_show_coach" && (
          <p className="co-fineprint" style={{ margin: 0 }}>
            <CircleAlert aria-hidden="true" className="inline size-4 align-[-3px]" /> L’élève a signalé ton absence : l’équipe du Cercle examine la séance.
          </p>
        )}
        {(closable || reportable) && (
          <label className="co-field">
            Compte rendu pour l’élève
            <textarea value={report} maxLength={5000} placeholder="Points travaillés, axes de progression, exercices…" onChange={(e) => setReport(e.target.value)} />
          </label>
        )}
        <div className="actions">
          {closable && (
            <>
              <button type="button" className="co-btn-sm accent" disabled={busy} onClick={() => void act(() => coachCloseBooking(booking.id, "completed", report), "Séance clôturée.")}>
                Séance faite
              </button>
              <button type="button" className="co-btn-sm" disabled={busy} onClick={() => void act(() => coachCloseBooking(booking.id, "no_show_student", report), "Absence de l’élève enregistrée.")}>
                Élève absent
              </button>
            </>
          )}
          {reportable && (
            <button type="button" className="co-btn-sm" disabled={busy || report === (booking.coach_report ?? "")} onClick={() => void act(() => coachSaveReport(booking.id, report), "Compte rendu enregistré.")}>
              Enregistrer le compte rendu
            </button>
          )}
          {booking.status === "confirmed" && !started && (
            <button type="button" className="co-btn-sm" onClick={onCancel}>
              Annuler la séance
            </button>
          )}
        </div>
      </div>
      <div className="side">
        <span className={cn("co-status", statusTone(booking.status))}>{COACH_STATUS[booking.status] ?? booking.status}</span>
        <span className="price">{euros(booking.coach_net_cents)}</span>
        <small>net pour toi · {euros(booking.price_cents)} payés</small>
      </div>
    </article>
  );
}

const COACH_STATUS: Record<string, string> = {
  pending_payment: "Paiement en cours",
  pending_parent: "Accord parental en attente",
  confirmed: "Confirmée",
  completed: "Réalisée",
  no_show_student: "Élève absent",
  no_show_coach: "Absence du coach",
  cancelled_student: "Annulée par l’élève",
  cancelled_coach: "Annulée par toi",
  cancelled_admin: "Annulée par Le Cercle",
  expired: "Expirée",
};

function CoachCancelDialog({ booking, onClose, onDone }: { booking: CoachBooking | null; onClose: () => void; onDone: () => void }) {
  const { notify } = useToast();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    if (!booking) return;
    setBusy(true);
    try {
      await coachCancelBooking(booking.id, reason);
      notify("Séance annulée : l’élève est remboursé et prévenu.");
      setReason("");
      onDone();
      onClose();
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "Annulation impossible.", "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={booking !== null} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Annuler cette séance ?</DialogTitle>
          {booking && (
            <DialogDescription>
              {booking.offer_title} avec {booking.student.display_name}, {formatDateTime(booking.starts_at)}.
            </DialogDescription>
          )}
        </DialogHeader>
        <div className="co-alert">
          <CircleAlert aria-hidden="true" />
          <div>L’élève est remboursé intégralement et automatiquement, et prévenu sur Discord. Les annulations répétées sont suivies par l’équipe.</div>
        </div>
        <label className="co-field">
          Message à l’élève (facultatif)
          <textarea value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
        </label>
        <DialogFooter className="gap-2 sm:gap-0">
          <button type="button" className="co-btn-sm" onClick={onClose} disabled={busy}>
            Garder la séance
          </button>
          <button type="button" className="co-btn-sm accent" onClick={confirm} disabled={busy}>
            Annuler et rembourser
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// --- Paiements ---------------------------------------------------------------------------------

const REQUIREMENT_LABELS: Record<string, string> = {
  external_account: "Coordonnées bancaires (IBAN)",
  "individual.id_number": "Numéro d’identification",
  "individual.verification.document": "Pièce d’identité",
  "individual.address.line1": "Adresse",
  "business_profile.url": "Site ou profil professionnel",
  "business_profile.mcc": "Activité",
  "tos_acceptance.date": "Acceptation des conditions Stripe",
};

function PaymentsTab({ space, onChange }: { space: CoachSpaceData; onChange: (data: CoachSpaceData) => void }) {
  const { notify } = useToast();
  const [params] = useSearchParams();
  const [busy, setBusy] = useState<string | null>(null);
  const payments = useAsync(fetchCoachPayments, []);
  const stripe = space.coach.stripe;

  // Retour de l'inscription Stripe : on relit l'état du compte.
  useEffect(() => {
    if (!params.get("stripe")) return;
    setBusy("refresh");
    stripeRefresh()
      .then((data) => {
        onChange(data);
        notify(data.coach.stripe.charges_enabled ? "Ton compte Stripe est prêt à encaisser." : "Inscription Stripe enregistrée : il reste des éléments à fournir.");
      })
      .catch((failure: unknown) => notify(failure instanceof Error ? failure.message : "Stripe injoignable.", "error"))
      .finally(() => setBusy(null));
    // Une seule relecture au retour.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const open = async (kind: "onboarding" | "dashboard") => {
    setBusy(kind);
    try {
      const { url } = kind === "onboarding" ? await stripeOnboarding() : await stripeDashboard();
      window.location.assign(url);
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "Stripe injoignable.", "error");
      setBusy(null);
    }
  };

  const steps: [string, boolean][] = [
    ["Compte créé", stripe.connected],
    ["Informations envoyées", stripe.details_submitted],
    ["Paiements activés", stripe.charges_enabled],
    ["Versements activés", stripe.payouts_enabled],
  ];

  return (
    <div className="cs-panel">
      <section className="cs-box" aria-labelledby="stripe-title">
        <header>
          <div>
            <h2 id="stripe-title">Paiements Stripe</h2>
            <p className="lead">
              Tu es le vendeur : les élèves te paient directement sur ton compte Stripe. Le Cercle prélève {(space.settings.commission_bps / 100).toLocaleString("fr-FR")} % et
              paie tous les frais Stripe : tu reçois toujours exactement le reste. Versements chaque lundi.
            </p>
          </div>
          {busy === "refresh" && <Loader2 className="size-5 animate-spin" aria-label="Vérification" />}
        </header>
        {!space.stripe_configured && (
          <div className="co-alert">
            <CircleAlert aria-hidden="true" />
            <div>Les paiements ne sont pas encore configurés sur le site : reviens un peu plus tard.</div>
          </div>
        )}
        <ol className="cs-kpis" style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {steps.map(([label, done]) => (
            <li key={label} className={cn("cs-kpi", done && "accent")}>
              <small>{label}</small>
              <b style={{ fontSize: 22, display: "flex", alignItems: "center", gap: 8 }}>
                {done ? <CheckCircle2 aria-hidden="true" className="size-6 text-primary" /> : <CircleAlert aria-hidden="true" className="size-6" />}
                {done ? "Oui" : "Non"}
              </b>
            </li>
          ))}
        </ol>
        {stripe.requirements_due.length > 0 && (
          <div className="co-alert">
            <CircleAlert aria-hidden="true" />
            <div>
              <b>Stripe attend encore :</b>
              {stripe.requirements_due.map((item) => REQUIREMENT_LABELS[item] ?? item).join(", ")}.
            </div>
          </div>
        )}
        <div className="co-badges">
          <button type="button" className="co-btn-sm accent" disabled={busy !== null || !space.stripe_configured} onClick={() => void open("onboarding")}>
            <CreditCard aria-hidden="true" />
            {stripe.details_submitted ? "Compléter mes informations" : "Configurer mes paiements"}
          </button>
          {stripe.connected && (
            <button type="button" className="co-btn-sm" disabled={busy !== null} onClick={() => void open("dashboard")}>
              <ExternalLink aria-hidden="true" />
              Ouvrir mon tableau de bord Stripe
            </button>
          )}
        </div>
      </section>

      <section className="cs-box" aria-labelledby="paid-title">
        <header>
          <h2 id="paid-title">Séances payées</h2>
        </header>
        {payments.loading && <div className="skeleton-block" role="status" aria-label="Chargement" />}
        {payments.data && payments.data.length === 0 && <p className="lead">Aucun paiement pour l’instant.</p>}
        <div className="cs-list">
          {(payments.data ?? []).map((row) => {
            const refunded = row.refunds.reduce((sum, r) => sum + (r.status === "failed" ? 0 : r.amount_cents), 0);
            return (
              <div key={row.id} className="cs-row">
                <div>
                  <b>{row.offer_title}</b>
                  <small style={{ display: "block" }}>
                    <UserRound aria-hidden="true" className="inline size-3.5 align-[-2px]" /> {row.student.display_name} · {formatDateTime(row.starts_at)}
                  </small>
                  {refunded > 0 && <small style={{ display: "block" }}>Remboursé à l’élève : {euros(refunded)} (commission rendue au prorata)</small>}
                </div>
                <div style={{ textAlign: "right" }}>
                  <b>{euros(row.coach_net_cents)}</b>
                  <small style={{ display: "block" }}>
                    {euros(row.price_cents)} payés · commission {euros(row.commission_cents)}
                  </small>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

// --- Statistiques ------------------------------------------------------------------------------

function StatsTab() {
  const { data, loading, error } = useAsync(fetchCoachStats, []);
  const totals = useMemo(() => {
    const months = data?.months ?? [];
    return {
      gross: months.reduce((s, m) => s + m.gross_cents, 0),
      net: months.reduce((s, m) => s + m.net_cents, 0),
      refunded: months.reduce((s, m) => s + m.refunded_cents, 0),
    };
  }, [data]);
  const max = Math.max(1, ...(data?.months ?? []).map((m) => m.gross_cents));
  const done = (data?.by_status.completed ?? 0) + (data?.by_status.no_show_student ?? 0);

  if (loading) return <div className="skeleton-block" role="status" aria-label="Chargement" />;
  if (error || !data)
    return (
      <div className="co-alert" role="alert">
        <div>Impossible de charger tes statistiques.</div>
      </div>
    );
  return (
    <div className="cs-panel">
      <div className="cs-kpis">
        <div className="cs-kpi">
          <small>Séances réalisées</small>
          <b>{done}</b>
        </div>
        <div className="cs-kpi">
          <small>À venir</small>
          <b>{data.by_status.confirmed ?? 0}</b>
        </div>
        <div className="cs-kpi accent">
          <small>Revenus nets</small>
          <b>{euros(totals.net)}</b>
        </div>
        <div className="cs-kpi">
          <small>Chiffre d’affaires</small>
          <b>{euros(totals.gross)}</b>
        </div>
        <div className="cs-kpi">
          <small>Annulées par l’élève</small>
          <b>{data.by_status.cancelled_student ?? 0}</b>
        </div>
      </div>
      <section className="cs-box" aria-labelledby="months-title">
        <header>
          <div>
            <h2 id="months-title">Par mois</h2>
            <p className="lead">Brut (payé par les élèves, remboursements déduits) et net (ce que tu reçois). Issu des données du site.</p>
          </div>
        </header>
        {data.months.length === 0 ? (
          <p className="lead">Pas encore de séance payée.</p>
        ) : (
          <div className="cs-bars">
            {data.months.map((m) => (
              <div key={m.month} className="cs-bar">
                <span>{new Date(`${m.month}-01T12:00:00`).toLocaleDateString("fr-FR", { month: "short", year: "numeric" })}</span>
                <span className="track" role="img" aria-label={`${m.sessions} séances, brut ${euros(m.gross_cents)}, net ${euros(m.net_cents)}`}>
                  <span className="gross" style={{ width: `${(m.gross_cents / max) * 100}%` }} />
                  <span className="net" style={{ width: `${(Math.max(0, m.net_cents) / max) * 100}%` }} />
                </span>
                <b>{euros(m.net_cents)}</b>
              </div>
            ))}
            <ul className="ag-legend">
              <li>
                <span className="sw" style={{ background: "var(--accent)" }} /> Net
              </li>
              <li>
                <span className="sw" style={{ background: "var(--wash)" }} /> Brut
              </li>
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
