import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AlertTriangle, Download, ExternalLink, FileJson, Plus, RotateCw, Search, UserMinus, UserPlus } from "lucide-react";
import { Field, inputClass } from "@/components/admin/Field";
import { useToast } from "@/components/feedback/Toast";
import { BrushUnderline } from "@/components/ink/Ink";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  adminAddBeta,
  adminCancelBooking,
  adminCloseBooking,
  adminCreateCoach,
  adminEvidence,
  adminExportUrl,
  adminFetchAudit,
  adminFetchBeta,
  adminFetchBookings,
  adminFetchCoaches,
  adminFetchDisputes,
  adminFetchIndicators,
  adminFetchPayments,
  adminFetchSettings,
  adminRefund,
  adminRemoveBeta,
  adminRetryRefund,
  adminSaveSettings,
  adminSearchUsers,
  adminValidateNoShow,
  type AdminBooking,
  type AdminPayment,
  type AdminUserHit,
  type CoachingSettings,
  COACH_STATUS_LABEL,
} from "@/data/coaching";
import { useAsync } from "@/hooks/useAsync";
import { euros, formatDateTime, formatShortDateTime, statusTone } from "@/lib/coachingTime";
import { cn } from "@/lib/utils";

/*
  Administration du coaching (cahier des charges, section 8.4), permission `coaching` : coachs,
  séances, paiements et litiges, bêta-testeurs, réglages, indicateurs et export des revenus
  (base DAC7), journal. Toute action est journalisée côté serveur (`coaching_audit_log`).
  L'onglet est dans l'adresse (`?onglet=…`).
*/

type Tab = "coachs" | "seances" | "paiements" | "litiges" | "beta" | "reglages" | "indicateurs" | "journal";
const TABS: [Tab, string][] = [
  ["coachs", "Coachs"],
  ["seances", "Séances"],
  ["paiements", "Paiements"],
  ["litiges", "Litiges"],
  ["beta", "Bêta"],
  ["reglages", "Réglages"],
  ["indicateurs", "Indicateurs et export"],
  ["journal", "Journal"],
];

const BOOKING_STATUS_LABEL: Record<string, string> = {
  pending_payment: "Paiement en attente",
  pending_parent: "Accord parental en attente",
  confirmed: "Confirmée",
  completed: "Réalisée",
  no_show_student: "Élève absent",
  no_show_coach: "Coach absent",
  cancelled_student: "Annulée (élève)",
  cancelled_coach: "Annulée (coach)",
  cancelled_admin: "Annulée (admin)",
  expired: "Expirée",
};
const PAYMENT_STATUS_LABEL: Record<string, string> = {
  succeeded: "Payé",
  partially_refunded: "Remboursé en partie",
  refunded: "Remboursé",
  disputed: "Litige",
};
const REFUND_STATUS_LABEL: Record<string, string> = { pending: "En cours", succeeded: "Effectué", failed: "Refusé", canceled: "Annulé" };

const parseEuros = (value: string): number | null => {
  if (!value.trim()) return null;
  const cents = Math.round(Number(value.replace(",", ".").replace(/\s/g, "")) * 100);
  return Number.isFinite(cents) && cents > 0 ? cents : NaN;
};

export function AdminCoaching() {
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find(([key]) => key === params.get("onglet"))?.[0] ?? "coachs") as Tab;
  return (
    <section>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl">Coaching</h1>
          <BrushUnderline className="mt-1 h-2 w-24 text-primary" />
        </div>
        <Button asChild variant="outline">
          <Link to="/coaching" target="_blank" rel="noopener">
            Voir sur le site
            <ExternalLink />
          </Link>
        </Button>
      </header>
      <div className="mt-8 flex flex-wrap gap-1 border-b border-border" role="tablist" aria-label="Rubriques du coaching">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setParams({ onglet: key }, { replace: true })}
            className="-mb-px border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-selected:border-primary aria-selected:font-medium aria-selected:text-foreground"
          >
            {label}
          </button>
        ))}
      </div>
      <div className="mt-6" role="tabpanel">
        {tab === "coachs" && <CoachesTab />}
        {tab === "seances" && <BookingsTab />}
        {tab === "paiements" && <PaymentsTab />}
        {tab === "litiges" && <DisputesTab />}
        {tab === "beta" && <BetaTab />}
        {tab === "reglages" && <SettingsTab />}
        {tab === "indicateurs" && <IndicatorsTab />}
        {tab === "journal" && <AuditTab />}
      </div>
    </section>
  );
}

function Loading() {
  return (
    <p role="status" className="py-10 text-center text-sm text-muted-foreground">
      Chargement…
    </p>
  );
}

function Failure({ error, onRetry }: { error: Error; onRetry: () => void }) {
  return (
    <div role="alert" className="border border-border p-6 text-center">
      <p>Chargement impossible ({error.message}).</p>
      <Button variant="outline" className="mt-4" onClick={onRetry}>
        Réessayer
      </Button>
    </div>
  );
}

function Chip({ tone, children }: { tone?: string; children: React.ReactNode }) {
  return <span className={cn("status-chip", (tone === "ok" || tone === "warn") && "status-open")}>{children}</span>;
}

/** Recherche d'un compte du site par pseudo (création d'un coach, bêta-testeurs). */
function UserPicker({ onPick, exclude }: { onPick: (user: AdminUserHit) => void; exclude?: (user: AdminUserHit) => boolean }) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<AdminUserHit[]>([]);
  const [searched, setSearched] = useState("");
  const term = query.trim();
  useEffect(() => {
    if (term.length < 2) return setHits([]);
    const timer = setTimeout(
      () =>
        adminSearchUsers(term)
          .then(setHits, () => setHits([]))
          .finally(() => setSearched(term)),
      250,
    );
    return () => clearTimeout(timer);
  }, [term]);
  const nothing = term.length >= 2 && searched === term && hits.length === 0;
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <input className={cn(inputClass, "h-10 pl-9")} placeholder="Pseudo du compte (2 lettres au moins)" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Rechercher un compte" />
      {hits.length > 0 && (
        <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-auto border border-border bg-background shadow-lg">
          {hits.map((user) => {
            const disabled = exclude?.(user) ?? false;
            return (
              <li key={user.id}>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    onPick(user);
                    setQuery("");
                    setHits([]);
                  }}
                  className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {user.avatar_url ? <img src={user.avatar_url} alt="" className="size-7 rounded-full object-cover" /> : <span className="size-7 rounded-full bg-muted" />}
                  <span className="flex-1">{user.display_name}</span>
                  {user.is_coach && <Chip>coach</Chip>}
                  {user.is_beta && <Chip>bêta</Chip>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {nothing && (
        <p role="status" className="mt-2 text-sm text-muted-foreground">
          Aucun compte « {term} ». La recherche porte sur les comptes du site, pas sur les fiches joueurs : la personne doit d’abord se connecter une fois au site (Discord ou e-mail).
        </p>
      )}
    </div>
  );
}

// --- Coachs ----------------------------------------------------------------------------------

function CoachesTab() {
  const { data, error, loading, reload } = useAsync(adminFetchCoaches, []);
  const [creating, setCreating] = useState(false);
  const pending = (data ?? []).filter((c) => c.status === "pending").length;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {data ? `${data.length} coach(s)` : ""} {pending > 0 && <strong className="text-primary">· {pending} à valider</strong>}
        </p>
        <Button className="text-primary-foreground!" onClick={() => setCreating(true)}>
          <Plus />
          Nouveau coach
        </Button>
      </div>
      {creating && <CreateCoach onClose={() => setCreating(false)} onCreated={reload} />}
      {loading && <Loading />}
      {error && <Failure error={error} onRetry={reload} />}
      {data && data.length === 0 && <p className="py-10 text-center text-muted-foreground">Aucun coach pour l’instant.</p>}
      <ul className="divide-y divide-border">
        {(data ?? []).map((coach) => (
          <li key={coach.id} className="grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <div className="flex min-w-0 items-center gap-4">
              {coach.photo_url ? <img src={coach.photo_url} alt="" className="size-12 shrink-0 rounded-full object-cover" /> : <span className="grid size-12 shrink-0 place-items-center rounded-full bg-foreground font-display text-background">{coach.display_name.slice(0, 2).toUpperCase()}</span>}
              <div className="min-w-0">
                <Link to={`/admin/coaching/coachs/${coach.id}`} className="block truncate font-display text-xl hover:text-primary">
                  {coach.display_name}
                </Link>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
                  <Chip tone={coach.status === "pending" || coach.status === "suspended" ? "warn" : coach.status === "active" ? "ok" : undefined}>{COACH_STATUS_LABEL[coach.status]}</Chip>
                  <span>/coaching/{coach.slug}</span>
                  <span>compte : {coach.user_name}</span>
                  <span>{coach.charges_enabled ? "Stripe prêt" : coach.stripe_account_id ? "Stripe incomplet" : "Sans compte Stripe"}</span>
                  <span>{coach.siret_masked ?? "SIRET manquant"}</span>
                  <span>{coach.active_offers} offre(s)</span>
                  <span>{coach.upcoming_count} séance(s) à venir</span>
                  {coach.coach_cancellations > 0 && <span className="text-primary">{coach.coach_cancellations} annulation(s) du coach</span>}
                  {coach.unverified_references > 0 && <span className="text-primary">{coach.unverified_references} référence(s) à vérifier</span>}
                  {coach.member_badge && <Chip>Membre du Cercle</Chip>}
                </div>
              </div>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link to={`/admin/coaching/coachs/${coach.id}`}>Ouvrir la fiche</Link>
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function CreateCoach({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const { notify } = useToast();
  const [user, setUser] = useState<AdminUserHit | null>(null);
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pick = (hit: AdminUserHit) => {
    setUser(hit);
    setName(hit.display_name);
    setSlug(
      hit.display_name
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, ""),
    );
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!user) return;
    setBusy(true);
    setError(null);
    try {
      const created = await adminCreateCoach({ user_id: user.id, slug, display_name: name || undefined, email: email || undefined });
      notify(created.stripe_error ? `Coach créé, mais le compte Stripe n’a pas pu l’être : ${created.stripe_error}` : "Coach créé (brouillon).", created.stripe_error ? "error" : "success");
      onCreated();
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Création impossible.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="space-y-4 border border-border p-5">
      <h2 className="font-display text-2xl">Nouveau coach</h2>
      <p className="text-sm text-muted-foreground">
        Le coach doit d’abord s’être connecté une fois au site. Son profil est créé en brouillon ; il le complète depuis son espace, puis tu l’actives. Si Stripe est configuré, son compte connecté est créé tout de suite (frais payés par la plateforme).
      </p>
      {user ? (
        <div className="flex items-center gap-3 text-sm">
          <strong>{user.display_name}</strong>
          <Button type="button" variant="ghost" size="sm" onClick={() => setUser(null)}>
            Changer
          </Button>
        </div>
      ) : (
        <UserPicker onPick={pick} exclude={(hit) => hit.is_coach} />
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="new-coach-slug" label="Adresse" required hint={`/coaching/${slug || "…"}`}>
          <input id="new-coach-slug" className={cn(inputClass, "h-10")} required pattern="[a-z0-9]+(-[a-z0-9]+)*" value={slug} onChange={(e) => setSlug(e.target.value)} />
        </Field>
        <Field id="new-coach-name" label="Nom affiché">
          <input id="new-coach-name" className={cn(inputClass, "h-10")} maxLength={64} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field id="new-coach-email" label="E-mail (Stripe)" hint="Transmis à Stripe, jamais stocké sur le site.">
          <input id="new-coach-email" type="email" className={cn(inputClass, "h-10")} value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
      </div>
      {error && (
        <p role="alert" className="text-sm text-primary">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" className="text-primary-foreground!" disabled={!user || !slug || busy}>
          {busy ? "Création…" : "Créer le coach"}
        </Button>
        <Button type="button" variant="outline" onClick={onClose}>
          Annuler
        </Button>
      </div>
    </form>
  );
}

// --- Séances ---------------------------------------------------------------------------------

function BookingsTab() {
  const coaches = useAsync(adminFetchCoaches, []);
  const [filters, setFilters] = useState({ status: "", coach_id: "", since: "", until: "", q: "", reported: false });
  const { data, error, loading, reload } = useAsync(() => adminFetchBookings(filters), [JSON.stringify(filters)]);
  const [cancel, setCancel] = useState<AdminBooking | null>(null);
  const { notify } = useToast();

  const act = async (action: () => Promise<unknown>, done: string) => {
    try {
      await action();
      notify(done);
      reload();
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "Action impossible.", "error");
    }
  };
  const downloadEvidence = async (booking: AdminBooking) => {
    try {
      const data = await adminEvidence(booking.id);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `preuves-seance-${booking.id.slice(0, 8)}.json`;
      link.click();
      URL.revokeObjectURL(link.href);
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "Export impossible.", "error");
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <select className={cn(inputClass, "h-10")} value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })} aria-label="Statut">
          <option value="">Tous les statuts</option>
          <option value="to_close">À clôturer</option>
          <option value="pending">En attente</option>
          <option value="cancelled">Annulées</option>
          {Object.entries(BOOKING_STATUS_LABEL).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
        <select className={cn(inputClass, "h-10")} value={filters.coach_id} onChange={(e) => setFilters({ ...filters, coach_id: e.target.value })} aria-label="Coach">
          <option value="">Tous les coachs</option>
          {(coaches.data ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.display_name}
            </option>
          ))}
        </select>
        <input type="date" className={cn(inputClass, "h-10")} value={filters.since} onChange={(e) => setFilters({ ...filters, since: e.target.value })} aria-label="Du" />
        <input type="date" className={cn(inputClass, "h-10")} value={filters.until} onChange={(e) => setFilters({ ...filters, until: e.target.value })} aria-label="Au" />
        <input className={cn(inputClass, "h-10")} placeholder="Élève ou coach" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} aria-label="Recherche" />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={filters.reported} onChange={(e) => setFilters({ ...filters, reported: e.target.checked })} />
          Absences signalées
        </label>
      </div>
      {loading && <Loading />}
      {error && <Failure error={error} onRetry={reload} />}
      {data && data.length === 0 && <p className="py-10 text-center text-muted-foreground">Aucune séance pour ces filtres.</p>}
      <ul className="divide-y divide-border">
        {(data ?? []).map((b) => {
          const started = new Date(b.starts_at).getTime() < Date.now();
          return (
            <li key={b.id} className="grid gap-3 py-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="font-display text-lg">{b.offer_title}</strong>
                  <Chip tone={statusTone(b.status)}>{BOOKING_STATUS_LABEL[b.status]}</Chip>
                  {b.minor && <Chip tone="warn">Mineur</Chip>}
                  {b.no_show_reported_at && b.status !== "no_show_coach" && <Chip tone="warn">Absence du coach signalée</Chip>}
                </div>
                <p className="text-sm text-muted-foreground">
                  {formatDateTime(b.starts_at)} · coach <strong className="text-foreground">{b.coach.display_name}</strong> · élève <strong className="text-foreground">{b.student.display_name}</strong>
                </p>
                <p className="text-xs text-muted-foreground">
                  {euros(b.price_cents)} · commission {euros(b.commission_cents)} ({b.commission_bps / 100} %) · net coach {euros(b.coach_net_cents)}
                  {b.amount_refunded_cents > 0 && ` · remboursé ${euros(b.amount_refunded_cents)}`}
                  {b.payment_status && ` · ${PAYMENT_STATUS_LABEL[b.payment_status] ?? b.payment_status}`}
                  {b.cancel_reason && ` · motif : ${b.cancel_reason}`}
                </p>
              </div>
              <div className="flex flex-wrap gap-1">
                {["confirmed", "pending_payment", "pending_parent"].includes(b.status) && (
                  <Button variant="outline" size="sm" onClick={() => setCancel(b)}>
                    Annuler
                  </Button>
                )}
                {b.status === "confirmed" && started && (
                  <Button variant="outline" size="sm" onClick={() => void act(() => adminCloseBooking(b.id), "Séance clôturée.")}>
                    Clôturer
                  </Button>
                )}
                {(b.no_show_reported_at || started) && ["confirmed", "completed", "no_show_student"].includes(b.status) && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => window.confirm("Valider l’absence du coach ? L’élève est remboursé en totalité.") && void act(() => adminValidateNoShow(b.id), "Absence du coach validée, élève remboursé.")}
                  >
                    Coach absent
                  </Button>
                )}
                <Button variant="ghost" size="sm" onClick={() => void downloadEvidence(b)}>
                  <FileJson />
                  Preuves
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      <AdminCancelDialog booking={cancel} onClose={() => setCancel(null)} onDone={reload} />
    </div>
  );
}

function AdminCancelDialog({ booking, onClose, onDone }: { booking: AdminBooking | null; onClose: () => void; onDone: () => void }) {
  const { notify } = useToast();
  const [reason, setReason] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cents = parseEuros(amount);
  const remaining = booking ? booking.price_cents - booking.amount_refunded_cents : 0;
  const submit = async () => {
    if (!booking || !reason.trim() || Number.isNaN(cents)) return;
    setBusy(true);
    setError(null);
    try {
      await adminCancelBooking(booking.id, reason.trim(), cents);
      notify("Séance annulée.");
      setReason("");
      setAmount("");
      onDone();
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Annulation impossible.");
      onDone();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={booking !== null} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Annuler la séance</DialogTitle>
          {booking && (
            <DialogDescription>
              {booking.offer_title} · {booking.coach.display_name} / {booking.student.display_name} · {formatDateTime(booking.starts_at)}
            </DialogDescription>
          )}
        </DialogHeader>
        <Field id="cancel-reason" label="Motif" required hint="Journalisé, visible par l’élève et le coach.">
          <textarea id="cancel-reason" className={cn(inputClass, "min-h-20 py-2")} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
        </Field>
        {booking?.paid && (
          <Field id="cancel-amount" label="Montant remboursé (€)" hint={`Vide = remboursement total (${euros(remaining)}). La commission est rendue au coach au prorata.`} error={Number.isNaN(cents) ? "Montant invalide." : undefined}>
            <input id="cancel-amount" inputMode="decimal" className={cn(inputClass, "h-10")} value={amount} placeholder={(remaining / 100).toFixed(2).replace(".", ",")} onChange={(e) => setAmount(e.target.value)} />
          </Field>
        )}
        {error && (
          <p role="alert" className="text-sm text-primary">
            {error}
          </p>
        )}
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Retour
          </Button>
          <Button onClick={submit} disabled={busy || !reason.trim() || Number.isNaN(cents)}>
            {busy ? "Annulation…" : "Annuler la séance"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// --- Paiements et litiges --------------------------------------------------------------------

function PaymentsTab() {
  const [status, setStatus] = useState("");
  const { data, error, loading, reload } = useAsync(() => adminFetchPayments(status || undefined), [status]);
  const [refunding, setRefunding] = useState<AdminPayment | null>(null);
  const { notify } = useToast();
  const failed = (data ?? []).flatMap((p) => p.refunds.filter((r) => r.status === "failed").map((r) => ({ payment: p, refund: r })));
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <select className={cn(inputClass, "h-10 w-auto")} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Statut du paiement">
          <option value="">Tous les paiements</option>
          {Object.entries(PAYMENT_STATUS_LABEL).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {failed.length > 0 && (
        <div role="alert" className="flex items-start gap-3 border border-primary/60 p-4 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          <div className="space-y-2">
            <strong>{failed.length} remboursement(s) refusé(s) par Stripe</strong>
            {failed.map(({ payment, refund }) => (
              <div key={refund.id} className="flex flex-wrap items-center gap-2">
                <span>
                  {payment.student_name} · {euros(refund.amount_cents)} · {refund.failure_message}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    try {
                      await adminRetryRefund(refund.id);
                      notify("Remboursement relancé.");
                      reload();
                    } catch (failure) {
                      notify(failure instanceof Error ? failure.message : "Relance impossible.", "error");
                    }
                  }}
                >
                  <RotateCw />
                  Relancer
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}
      {loading && <Loading />}
      {error && <Failure error={error} onRetry={reload} />}
      {data && data.length === 0 && <p className="py-10 text-center text-muted-foreground">Aucun paiement.</p>}
      <ul className="divide-y divide-border">
        {(data ?? []).map((p) => {
          const remaining = p.amount_cents - p.amount_refunded_cents;
          return (
            <li key={p.id} className="grid gap-3 py-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="font-display text-lg">{euros(p.amount_cents)}</strong>
                  <Chip tone={p.status === "disputed" ? "warn" : p.status === "succeeded" ? "ok" : undefined}>{PAYMENT_STATUS_LABEL[p.status]}</Chip>
                  {p.payer_kind === "parent" && <Chip>Payé par le représentant</Chip>}
                </div>
                <p className="text-sm text-muted-foreground">
                  {p.offer_title} · {p.coach_name} / {p.student_name} · séance du {formatShortDateTime(p.starts_at)} · payé le {formatShortDateTime(p.created_at)}
                </p>
                <p className="text-xs text-muted-foreground">
                  Commission {euros(p.commission_cents)} · {p.payment_intent_id}
                </p>
                {p.refunds.length > 0 && (
                  <ul className="mt-1 space-y-0.5 text-xs">
                    {p.refunds.map((r) => (
                      <li key={r.id}>
                        Remboursement {euros(r.amount_cents)} ({REFUND_STATUS_LABEL[r.status]}, par {r.initiated_by}) · commission rendue {euros(r.commission_refunded_cents)} · {r.reason}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="flex flex-wrap gap-1">
                {remaining > 0 && (
                  <Button variant="outline" size="sm" onClick={() => setRefunding(p)}>
                    Rembourser
                  </Button>
                )}
                <Button asChild variant="ghost" size="sm">
                  <a href={p.stripe_url} target="_blank" rel="noreferrer noopener">
                    Stripe
                    <ExternalLink />
                  </a>
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      <RefundDialog payment={refunding} onClose={() => setRefunding(null)} onDone={reload} />
    </div>
  );
}

function RefundDialog({ payment, onClose, onDone }: { payment: AdminPayment | null; onClose: () => void; onDone: () => void }) {
  const { notify } = useToast();
  const [reason, setReason] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cents = parseEuros(amount);
  const remaining = payment ? payment.amount_cents - payment.amount_refunded_cents : 0;
  const prorata = payment && cents && !Number.isNaN(cents) ? Math.round((payment.commission_cents * cents) / payment.amount_cents) : null;
  const submit = async () => {
    if (!payment || !reason.trim() || Number.isNaN(cents)) return;
    setBusy(true);
    setError(null);
    try {
      await adminRefund(payment.id, reason.trim(), cents);
      notify("Remboursement envoyé à Stripe.");
      setReason("");
      setAmount("");
      onDone();
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Remboursement impossible.");
      onDone();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={payment !== null} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Rembourser</DialogTitle>
          {payment && (
            <DialogDescription>
              {payment.offer_title} · {payment.student_name} · {euros(remaining)} encore remboursables
            </DialogDescription>
          )}
        </DialogHeader>
        <Field id="refund-amount" label="Montant (€)" hint="Vide = tout ce qui reste." error={Number.isNaN(cents) ? "Montant invalide." : undefined}>
          <input id="refund-amount" inputMode="decimal" className={cn(inputClass, "h-10")} value={amount} placeholder={(remaining / 100).toFixed(2).replace(".", ",")} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        {prorata !== null && <p className="text-xs text-muted-foreground">Commission rendue au coach : environ {euros(prorata)} (calcul exact par Stripe).</p>}
        <Field id="refund-reason" label="Motif" required hint="Journalisé.">
          <textarea id="refund-reason" className={cn(inputClass, "min-h-20 py-2")} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <p className="text-xs text-muted-foreground">Les frais Stripe du paiement initial ne sont pas restitués : ils restent à la charge du Cercle.</p>
        {error && (
          <p role="alert" className="text-sm text-primary">
            {error}
          </p>
        )}
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Retour
          </Button>
          <Button onClick={submit} disabled={busy || !reason.trim() || Number.isNaN(cents)}>
            {busy ? "Envoi…" : "Rembourser"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DisputesTab() {
  const { data, error, loading, reload } = useAsync(adminFetchDisputes, []);
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Les litiges se traitent dans Stripe. Le site n’envoie pas de preuves : télécharge l’export de preuves de la séance (onglet Séances) et joins-le dans Stripe avant l’échéance.
      </p>
      {loading && <Loading />}
      {error && <Failure error={error} onRetry={reload} />}
      {data && data.length === 0 && <p className="py-10 text-center text-muted-foreground">Aucun litige. Tant mieux.</p>}
      <ul className="divide-y divide-border">
        {(data ?? []).map((d) => (
          <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="font-display text-lg">{euros(d.amount_cents)}</strong>
                <Chip tone={d.status === "won" ? "ok" : "warn"}>{d.status}</Chip>
                {d.reason && <span className="text-xs text-muted-foreground">{d.reason}</span>}
              </div>
              <p className="text-sm text-muted-foreground">
                {d.coach_name ?? "coach inconnu"} / {d.student_name ?? "élève inconnu"} · ouvert le {formatShortDateTime(d.created_at)}
                {d.evidence_due_by && <strong className="text-primary"> · preuves avant le {formatShortDateTime(d.evidence_due_by)}</strong>}
              </p>
            </div>
            <Button asChild variant="outline" size="sm">
              <a href={d.stripe_url} target="_blank" rel="noreferrer noopener">
                Ouvrir dans Stripe
                <ExternalLink />
              </a>
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// --- Bêta ------------------------------------------------------------------------------------

function BetaTab() {
  const { data, error, loading, reload } = useAsync(adminFetchBeta, []);
  const { notify } = useToast();
  const ids = useMemo(() => new Set((data ?? []).map((u) => u.id)), [data]);
  return (
    <div className="max-w-2xl space-y-5">
      <p className="text-sm text-muted-foreground">
        Tant que <code>COACHING_PUBLIC=false</code>, seuls les bêta-testeurs (et les responsables du coaching) voient le coaching. Les paiements sont réels.
      </p>
      <UserPicker
        exclude={(hit) => ids.has(hit.id)}
        onPick={async (hit) => {
          try {
            await adminAddBeta(hit.id);
            notify(`${hit.display_name} est bêta-testeur.`);
            reload();
          } catch (failure) {
            notify(failure instanceof Error ? failure.message : "Ajout impossible.", "error");
          }
        }}
      />
      {loading && <Loading />}
      {error && <Failure error={error} onRetry={reload} />}
      {data && data.length === 0 && <p className="py-6 text-center text-muted-foreground">Aucun bêta-testeur.</p>}
      <ul className="divide-y divide-border">
        {(data ?? []).map((u) => (
          <li key={u.id} className="flex items-center justify-between gap-3 py-3">
            <span className="flex items-center gap-3">
              {u.avatar_url ? <img src={u.avatar_url} alt="" className="size-8 rounded-full object-cover" /> : <UserPlus className="size-5" aria-hidden="true" />}
              {u.display_name}
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={async () => {
                try {
                  await adminRemoveBeta(u.id);
                  notify("Accès bêta retiré.");
                  reload();
                } catch (failure) {
                  notify(failure instanceof Error ? failure.message : "Retrait impossible.", "error");
                }
              }}
            >
              <UserMinus />
              Retirer
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// --- Réglages --------------------------------------------------------------------------------

function SettingsTab() {
  const { data, error, loading, reload } = useAsync(adminFetchSettings, []);
  if (loading) return <Loading />;
  if (error || !data) return <Failure error={error ?? new Error("vide")} onRetry={reload} />;
  return <SettingsForm initial={data} onSaved={reload} />;
}

function SettingsForm({ initial, onSaved }: { initial: CoachingSettings; onSaved: () => void }) {
  const { notify } = useToast();
  const [form, setForm] = useState({
    commission: String(initial.commission_bps / 100).replace(".", ","),
    min_price: (initial.min_price_cents / 100).toFixed(2).replace(".", ","),
    max_price: initial.max_price_cents ? (initial.max_price_cents / 100).toFixed(2).replace(".", ",") : "",
    booking_horizon_days: initial.booking_horizon_days,
    min_notice_hours: initial.min_notice_hours,
    refund_deadline_hours: initial.refund_deadline_hours,
    hold_minutes: initial.hold_minutes,
    parent_hold_hours: initial.parent_hold_hours,
    max_upcoming_per_student: initial.max_upcoming_per_student,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const num = (value: string) => Number(value.replace(",", "."));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await adminSaveSettings({
        commission_bps: Math.round(num(form.commission) * 100),
        min_price_cents: Math.round(num(form.min_price) * 100),
        max_price_cents: form.max_price.trim() ? Math.round(num(form.max_price) * 100) : null,
        booking_horizon_days: form.booking_horizon_days,
        min_notice_hours: form.min_notice_hours,
        refund_deadline_hours: form.refund_deadline_hours,
        hold_minutes: form.hold_minutes,
        parent_hold_hours: form.parent_hold_hours,
        max_upcoming_per_student: form.max_upcoming_per_student,
      });
      notify("Réglages enregistrés (les séances existantes ne changent pas).");
      onSaved();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Enregistrement impossible.");
    } finally {
      setBusy(false);
    }
  };
  const numberField = (key: keyof typeof form, label: string, hint: string, min: number) => (
    <Field id={`set-${key}`} label={label} hint={hint}>
      <input id={`set-${key}`} type="number" min={min} className={cn(inputClass, "h-10")} value={form[key] as number} onChange={(e) => setForm({ ...form, [key]: Number(e.target.value) })} />
    </Field>
  );
  return (
    <form onSubmit={submit} className="max-w-3xl space-y-6">
      <div className="grid gap-3 border border-border p-4 text-sm sm:grid-cols-2">
        <span>
          Coaching public : <strong>{initial.coaching_public ? "oui" : "non (bêta privée)"}</strong>
        </span>
        <span>
          Stripe : <strong>{initial.stripe_configured ? (initial.stripe_test_mode ? "configuré (mode test)" : "configuré (production)") : "non configuré"}</strong>
        </span>
        <span>
          Webhook Connect : <strong>{initial.webhook_configured ? "configuré" : "non configuré"}</strong>
        </span>
        <span className="text-muted-foreground">Ces trois points se règlent dans le fichier .env du serveur (cf. docs/coaching.md).</span>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="set-commission" label="Commission (%)" hint="Prélevée sur chaque séance, frais Stripe compris.">
          <input id="set-commission" inputMode="decimal" className={cn(inputClass, "h-10")} value={form.commission} onChange={(e) => setForm({ ...form, commission: e.target.value })} />
        </Field>
        <Field id="set-min" label="Prix minimum (€)" hint="Plancher d’une offre.">
          <input id="set-min" inputMode="decimal" className={cn(inputClass, "h-10")} value={form.min_price} onChange={(e) => setForm({ ...form, min_price: e.target.value })} />
        </Field>
        <Field id="set-max" label="Prix maximum (€)" hint="Vide = pas de plafond.">
          <input id="set-max" inputMode="decimal" className={cn(inputClass, "h-10")} value={form.max_price} onChange={(e) => setForm({ ...form, max_price: e.target.value })} />
        </Field>
        {numberField("booking_horizon_days", "Horizon (jours)", "Réservation au plus tard dans…", 1)}
        {numberField("min_notice_hours", "Préavis (heures)", "Réservation au plus tôt dans…", 0)}
        {numberField("refund_deadline_hours", "Délai de remboursement (h)", "Annulation remboursée jusqu’à … avant.", 0)}
        {numberField("hold_minutes", "Garde du paiement (min)", "30 au minimum (Stripe).", 30)}
        {numberField("parent_hold_hours", "Garde d’un mineur (h)", "Accord et paiement du représentant.", 1)}
        {numberField("max_upcoming_per_student", "Séances à venir par élève", "Plafond.", 1)}
      </div>
      {error && (
        <p role="alert" className="text-sm text-primary">
          {error}
        </p>
      )}
      <p className="text-xs text-muted-foreground">Dernière modification : {formatShortDateTime(initial.updated_at)}. Chaque modification est journalisée.</p>
      <Button type="submit" className="text-primary-foreground!" disabled={busy}>
        {busy ? "Enregistrement…" : "Enregistrer les réglages"}
      </Button>
    </form>
  );
}

// --- Indicateurs et export -------------------------------------------------------------------

function IndicatorsTab() {
  const year = new Date().getFullYear();
  const [since, setSince] = useState(`${year}-01-01`);
  const [until, setUntil] = useState(new Date().toISOString().slice(0, 10));
  const { data, error, loading, reload } = useAsync(() => adminFetchIndicators(since, until), [since, until]);
  const tiles: [string, string, boolean?][] = data
    ? [
        ["Séances payées", String(data.sessions_paid)],
        ["Chiffre d’affaires (brut)", euros(data.gross_cents)],
        ["Remboursé", euros(data.refunded_cents)],
        ["Commission nette", euros(data.commission_cents), true],
        ["Frais Stripe estimés", euros(data.estimated_stripe_fees_cents)],
        ["Marge estimée", euros(data.estimated_margin_cents), true],
        ["Taux d’annulation", `${(data.cancellation_rate * 100).toFixed(1).replace(".", ",")} %`],
        ["Paiements", String(data.payments)],
      ]
    : [];
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        <Field id="ind-since" label="Du">
          <input id="ind-since" type="date" className={cn(inputClass, "h-10")} value={since} onChange={(e) => setSince(e.target.value)} />
        </Field>
        <Field id="ind-until" label="Au">
          <input id="ind-until" type="date" className={cn(inputClass, "h-10")} value={until} onChange={(e) => setUntil(e.target.value)} />
        </Field>
        <Button asChild variant="outline">
          <a href={adminExportUrl(since, until)}>
            <Download />
            Export CSV des revenus (DAC7)
          </a>
        </Button>
      </div>
      {loading && <Loading />}
      {error && <Failure error={error} onRetry={reload} />}
      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {tiles.map(([label, value, accent]) => (
              <div key={label} className={cn("border border-border p-4", accent && "border-t-2 border-t-primary")}>
                <p className="text-xs font-semibold uppercase tracking-[.12em] text-muted-foreground">{label}</p>
                <p className="mt-2 font-display text-3xl tabular-nums">{value}</p>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Frais Stripe estimés à 1,5 % + 0,25 € par paiement (carte européenne) : la valeur exacte est dans le tableau de bord Stripe. L’export CSV regroupe, par coach et par trimestre, le nombre de transactions, le montant brut, les remboursements et la commission nette.
          </p>
          <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
            {Object.entries(data.bookings_by_status).map(([key, n]) => (
              <Chip key={key}>
                {BOOKING_STATUS_LABEL[key] ?? key} : {n}
              </Chip>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// --- Journal ---------------------------------------------------------------------------------

const ACTION_LABEL: Record<string, string> = {
  "coach.create": "Coach créé",
  "coach.status": "Statut du coach",
  "coach.badge": "Badge",
  "coach.slug": "Adresse du coach",
  "reference.verify": "Référence vérifiée",
  "reference.unverify": "Vérification retirée",
  "settings.update": "Réglages",
  "booking.cancel": "Séance annulée",
  "booking.close": "Séance clôturée",
  "booking.no_show_coach": "Absence du coach",
  "booking.evidence": "Export de preuves",
  "refund.create": "Remboursement",
  "refund.retry": "Remboursement relancé",
  "refund.external": "Remboursement fait dans Stripe",
  "beta.add": "Bêta ajouté",
  "beta.remove": "Bêta retiré",
  "stripe_account.create": "Compte Stripe créé",
  "export.revenue": "Export des revenus",
};

function AuditTab() {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebounced(query);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);
  const { data, error, loading, reload } = useAsync(() => adminFetchAudit(debounced, page), [debounced, page]);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;
  return (
    <div className="space-y-4">
      <input className={cn(inputClass, "h-10 max-w-md")} placeholder="Rechercher (personne, action, montant…)" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Rechercher dans le journal" />
      {loading && <Loading />}
      {error && <Failure error={error} onRetry={reload} />}
      {data && data.items.length === 0 && <p className="py-10 text-center text-muted-foreground">Aucune entrée.</p>}
      <ul className="divide-y divide-border">
        {(data?.items ?? []).map((entry) => (
          <li key={entry.id} className="py-3 text-sm">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <strong>{ACTION_LABEL[entry.action] ?? entry.action}</strong>
              <span className="text-muted-foreground">par {entry.actor_label}</span>
              <span className="text-xs text-muted-foreground">{formatShortDateTime(entry.at)}</span>
            </div>
            {(entry.before || entry.after) && (
              <p className="mt-1 break-words text-xs text-muted-foreground">
                {entry.before && <>avant : {JSON.stringify(entry.before)} · </>}
                {entry.after && <>après : {JSON.stringify(entry.after)}</>}
              </p>
            )}
          </li>
        ))}
      </ul>
      {pages > 1 && (
        <div className="flex items-center gap-2 text-sm">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Précédent
          </Button>
          <span>
            {page} / {pages}
          </span>
          <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>
            Suivant
          </Button>
        </div>
      )}
    </div>
  );
}
