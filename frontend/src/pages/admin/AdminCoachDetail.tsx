import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, BadgeCheck, ExternalLink, RotateCw, ShieldOff } from "lucide-react";
import { Field, inputClass } from "@/components/admin/Field";
import { useToast } from "@/components/feedback/Toast";
import { BrushUnderline } from "@/components/ink/Ink";
import { Button } from "@/components/ui/button";
import {
  adminCreateStripeAccount,
  adminFetchCoach,
  adminRefreshStripe,
  adminSetCoachBadge,
  adminSetCoachSlug,
  adminSetCoachStatus,
  adminVerifyReference,
  COACH_STATUS_LABEL,
  type AdminCoachDetail,
  type CoachStatus,
} from "@/data/coaching";
import { useAsync } from "@/hooks/useAsync";
import { durationLabel, euros } from "@/lib/coachingTime";
import { cn } from "@/lib/utils";
import { SafeImage } from "@/components/coaching/SafeImage";

/*
  Fiche d'un coach dans l'administration : statut (avec motif), badge « Membre du Cercle »,
  adresse, vérification des références, compte Stripe (création, relecture, tableau de bord),
  offres et compteurs de séances. Le coach complète lui-même sa fiche depuis son espace.
*/
const MISSING_LABEL: Record<string, string> = {
  profile: "présentation ou photo",
  siret: "SIRET",
  stripe: "inscription Stripe",
  stripe_review: "vérification Stripe en cours",
  contact: "Discord ou lien de visio",
  offers: "offre active",
  availability: "disponibilités à venir",
};

export function AdminCoachDetail() {
  const { id = "" } = useParams();
  const { data, error, loading, reload } = useAsync(() => adminFetchCoach(id), [id]);
  const [detail, setDetail] = useState<AdminCoachDetail | null>(null);
  const current = detail ?? data;

  return (
    <section className="space-y-8">
      <Link to="/admin/coaching" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" />
        Tous les coachs
      </Link>
      {loading && !current && <p role="status">Chargement…</p>}
      {error && (
        <div role="alert" className="border border-border p-6 text-center">
          <p>Coach introuvable ({error.message}).</p>
          <Button variant="outline" className="mt-4" onClick={reload}>
            Réessayer
          </Button>
        </div>
      )}
      {current && <Detail detail={current} onChange={setDetail} />}
    </section>
  );
}

function Detail({ detail, onChange }: { detail: AdminCoachDetail; onChange: (d: AdminCoachDetail) => void }) {
  const { notify } = useToast();
  const { coach } = detail;
  const [status, setStatus] = useState<CoachStatus>(coach.status);
  const [reason, setReason] = useState("");
  const [slug, setSlug] = useState(coach.slug);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<AdminCoachDetail>, done: string) => {
    setBusy(true);
    try {
      onChange(await action());
      notify(done);
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "Action impossible.", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <header className="flex flex-wrap items-center gap-5">
        <SafeImage
          src={coach.photo_url ?? coach.account_avatar}
          className="size-20 rounded-full object-cover"
          fallback={<span className="grid size-20 place-items-center rounded-full bg-foreground font-display text-2xl text-background">{coach.display_name.slice(0, 2).toUpperCase()}</span>}
        />
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-4xl">{coach.display_name}</h1>
          <BrushUnderline className="mt-1 h-2 w-24 text-primary" />
          <p className="mt-2 text-sm text-muted-foreground">
            Compte du site : {detail.user?.display_name ?? "?"} · {COACH_STATUS_LABEL[coach.status]} · {detail.bookable ? "réservable" : "non réservable"}
            {coach.missing.length > 0 && ` · manque : ${coach.missing.map((m) => MISSING_LABEL[m] ?? m).join(", ")}`}
          </p>
        </div>
        <Button asChild variant="outline">
          <Link to={`/coaching/${coach.slug}`} target="_blank" rel="noopener">
            Fiche publique
            <ExternalLink />
          </Link>
        </Button>
      </header>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4 border border-border p-5">
          <h2 className="font-display text-2xl">Statut</h2>
          <p className="text-sm text-muted-foreground">
            « Actif » publie le profil ; il n’est réservable qu’avec un SIRET et un compte Stripe prêt. « Suspendu » retire le profil des réservations (les séances confirmées restent, à annuler une à une si besoin).
          </p>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Statut du coach">
            {(Object.keys(COACH_STATUS_LABEL) as CoachStatus[]).map((key) => (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={status === key}
                onClick={() => setStatus(key)}
                className="border border-border px-3 py-1.5 text-sm aria-checked:border-primary aria-checked:font-medium aria-checked:text-primary"
              >
                {COACH_STATUS_LABEL[key]}
              </button>
            ))}
          </div>
          <Field id="status-reason" label="Motif (journalisé)">
            <input id="status-reason" className={cn(inputClass, "h-10")} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <Button className="text-primary-foreground!" disabled={busy || status === coach.status} onClick={() => void run(() => adminSetCoachStatus(coach.id, status, reason || undefined), "Statut mis à jour.")}>
            Appliquer
          </Button>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={coach.member_badge} disabled={busy} onChange={(e) => void run(() => adminSetCoachBadge(coach.id, e.target.checked), "Badge mis à jour.")} />
              Badge « Membre du Cercle »
            </label>
          </div>
          <div className="flex flex-wrap items-end gap-2 border-t border-border pt-4">
            <Field id="coach-slug" label="Adresse" hint={`/coaching/${slug}`} className="flex-1">
              <input id="coach-slug" className={cn(inputClass, "h-10")} value={slug} onChange={(e) => setSlug(e.target.value)} />
            </Field>
            <Button variant="outline" disabled={busy || slug === coach.slug} onClick={() => void run(() => adminSetCoachSlug(coach.id, slug), "Adresse mise à jour.")}>
              Renommer
            </Button>
          </div>
        </div>

        <div className="space-y-4 border border-border p-5">
          <h2 className="font-display text-2xl">Stripe</h2>
          {detail.stripe_account_id ? (
            <>
              <dl className="grid grid-cols-2 gap-2 text-sm">
                <dt className="text-muted-foreground">Compte</dt>
                <dd className="font-mono text-xs">{detail.stripe_account_id}</dd>
                <dt className="text-muted-foreground">Informations envoyées</dt>
                <dd>{coach.stripe.details_submitted ? "oui" : "non"}</dd>
                <dt className="text-muted-foreground">Paiements</dt>
                <dd>{coach.stripe.charges_enabled ? "activés" : "bloqués"}</dd>
                <dt className="text-muted-foreground">Versements</dt>
                <dd>{coach.stripe.payouts_enabled ? "activés" : "bloqués"}</dd>
              </dl>
              {coach.stripe.requirements_due.length > 0 && <p className="text-sm text-primary">Stripe attend : {coach.stripe.requirements_due.join(", ")}</p>}
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" disabled={busy} onClick={() => void run(() => adminRefreshStripe(coach.id), "État Stripe relu.")}>
                  <RotateCw />
                  Relire l’état
                </Button>
                {detail.stripe_dashboard_url && (
                  <Button asChild variant="ghost">
                    <a href={detail.stripe_dashboard_url} target="_blank" rel="noreferrer noopener">
                      Ouvrir dans Stripe
                      <ExternalLink />
                    </a>
                  </Button>
                )}
              </div>
            </>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                Pas encore de compte connecté. Il est créé avec les frais et les pertes à la charge de la plateforme ; le coach peut aussi le créer lui-même depuis son espace (« Configurer mes paiements »).
              </p>
              <Field id="stripe-email" label="E-mail du coach (facultatif)" hint="Transmis à Stripe, jamais stocké sur le site.">
                <input id="stripe-email" type="email" className={cn(inputClass, "h-10")} value={email} onChange={(e) => setEmail(e.target.value)} />
              </Field>
              <Button className="text-primary-foreground!" disabled={busy} onClick={() => void run(() => adminCreateStripeAccount(coach.id, email), "Compte Stripe créé.")}>
                Créer le compte Stripe
              </Button>
            </>
          )}
          <div className="border-t border-border pt-4 text-sm">
            <h3 className="mb-2 font-semibold">Séances</h3>
            <div className="flex flex-wrap gap-2">
              {Object.entries(detail.bookings_by_status).length === 0 && <span className="text-muted-foreground">Aucune séance.</span>}
              {Object.entries(detail.bookings_by_status).map(([key, n]) => (
                <span key={key} className="status-chip">
                  {key} : {n}
                </span>
              ))}
            </div>
            <Link to={`/admin/coaching?onglet=seances`} className="mt-2 inline-block text-primary underline">
              Voir les séances
            </Link>
          </div>
        </div>
      </div>

      <div className="space-y-3 border border-border p-5">
        <h2 className="font-display text-2xl">Références</h2>
        <p className="text-sm text-muted-foreground">Seules les références vérifiées apparaissent sur la fiche publique. Une référence modifiée par le coach revient « à vérifier ».</p>
        {detail.references.length === 0 && <p className="text-sm text-muted-foreground">Aucune référence saisie.</p>}
        <ul className="divide-y divide-border">
          {detail.references.map((ref) => (
            <li key={ref.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <strong>{ref.team_or_org}</strong>
                <span className="text-sm text-muted-foreground"> · {[ref.role, ref.period, ref.result].filter(Boolean).join(" · ")}</span>
                {ref.url && (
                  <a href={ref.url} target="_blank" rel="noreferrer noopener" className="ml-2 text-sm text-primary underline">
                    preuve
                  </a>
                )}
              </div>
              {ref.verified ? (
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => void run(() => adminVerifyReference(coach.id, ref.id, false), "Vérification retirée.")}>
                  <ShieldOff />
                  Retirer la vérification
                </Button>
              ) : (
                <Button variant="outline" size="sm" disabled={busy} onClick={() => void run(() => adminVerifyReference(coach.id, ref.id, true), "Référence vérifiée.")}>
                  <BadgeCheck />
                  Vérifier
                </Button>
              )}
            </li>
          ))}
        </ul>
      </div>

      <div className="space-y-3 border border-border p-5">
        <h2 className="font-display text-2xl">Offres</h2>
        {detail.offers.length === 0 && <p className="text-sm text-muted-foreground">Aucune offre.</p>}
        <ul className="divide-y divide-border">
          {detail.offers.map((offer) => (
            <li key={offer.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
              <span>
                <strong>{offer.title}</strong> · {durationLabel(offer.duration_minutes)} · {offer.session_type}
                {!offer.active && <span className="status-chip ml-2">masquée</span>}
              </span>
              <span className="font-display text-lg">{euros(offer.price_cents)}</span>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
