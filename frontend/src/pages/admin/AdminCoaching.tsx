import { useState, type FormEvent } from "react";
import { BadgeCheck, ChevronDown, ChevronRight } from "lucide-react";
import { useToast } from "@/components/feedback/Toast";
import { BrushUnderline } from "@/components/ink/Ink";
import { Button } from "@/components/ui/button";
import {
  adminCancelBooking,
  adminCreateCoach,
  adminFetchSettings,
  adminListBookings,
  adminListCoaches,
  adminReadCoach,
  adminSaveSettings,
  adminUpdateCoach,
  adminVerifyReference,
  formatDateTime,
  formatPrice,
  type CoachAdmin,
  type CoachingSettings,
} from "@/data/coaching";
import { useAsync } from "@/hooks/useAsync";

/*
  Administration du coaching (permission `coaching`) : validation des coachs, vérification de leurs
  références, réglages (taux de commission, délais), séances. Chaque modification est journalisée
  côté API (journal d'audit).
*/

const STATUS: Record<CoachAdmin["status"], string> = {
  draft: "Brouillon",
  pending: "En attente de validation",
  active: "Actif",
  suspended: "Suspendu",
};

const message = (error: unknown) => (error instanceof Error ? error.message : "Une erreur est survenue.");
const selectClass = "rounded-md border border-input bg-background px-2 py-1 text-sm";

function CoachReferences({ coach }: { coach: CoachAdmin }) {
  const { notify } = useToast();
  const { data, loading, reload } = useAsync(() => adminReadCoach(coach.id), [coach.id]);
  if (loading || !data) return <p className="py-2 text-sm text-muted-foreground">Chargement…</p>;
  return (
    <div className="space-y-2 py-3 text-sm">
      <p className="text-muted-foreground">
        {data.missing.length > 0 ? `Profil incomplet : ${data.missing.join(", ")}.` : "Profil complet."} SIRET : {data.siret ?? "non renseigné"}
        {data.legal_name ? ` · ${data.legal_name}` : ""}
      </p>
      {data.references.length === 0 && <p className="text-muted-foreground">Aucune référence déclarée.</p>}
      {data.references.map((reference) => (
        <div key={reference.id} className="flex items-center justify-between gap-3 border-t border-border pt-2">
          <span>
            <b>{reference.title}</b>
            {[reference.organisation, reference.placement, reference.year].filter(Boolean).length > 0 &&
              ` · ${[reference.organisation, reference.placement, reference.year].filter(Boolean).join(" · ")}`}
            {reference.url && (
              <>
                {" "}
                <a className="text-primary underline" href={reference.url} target="_blank" rel="noopener noreferrer">
                  preuve
                </a>
              </>
            )}
          </span>
          <Button
            size="sm"
            variant={reference.verified ? "default" : "outline"}
            onClick={async () => {
              try {
                await adminVerifyReference(coach.id, reference.id, !reference.verified);
                reload();
              } catch (error) {
                notify(message(error), "error");
              }
            }}
          >
            <BadgeCheck />
            {reference.verified ? "Vérifiée" : "Marquer vérifiée"}
          </Button>
        </div>
      ))}
    </div>
  );
}

function CoachesSection() {
  const { notify } = useToast();
  const { data, error, loading, reload } = useAsync(adminListCoaches, []);
  const [open, setOpen] = useState<string | null>(null);
  const [discordId, setDiscordId] = useState("");
  const [name, setName] = useState("");

  const update = async (coach: CoachAdmin, patch: Parameters<typeof adminUpdateCoach>[1]) => {
    try {
      await adminUpdateCoach(coach.id, patch);
      reload();
    } catch (caught) {
      notify(message(caught), "error");
    }
  };
  const create = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await adminCreateCoach({ discord_id: discordId.trim(), display_name: name.trim() });
      setDiscordId("");
      setName("");
      notify("Profil de coach créé (brouillon).");
      reload();
    } catch (caught) {
      notify(message(caught), "error");
    }
  };

  return (
    <section className="mt-10">
      <h2 className="font-display text-2xl">Coachs</h2>
      <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={create}>
        <label className="grid gap-1 text-sm">
          Identifiant Discord
          <input className={`${selectClass} w-56`} required pattern="\d{15,20}" value={discordId} onChange={(e) => setDiscordId(e.target.value)} />
        </label>
        <label className="grid gap-1 text-sm">
          Nom affiché
          <input className={`${selectClass} w-56`} required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <Button type="submit">Créer un coach</Button>
        <p className="basis-full text-xs text-muted-foreground">
          La personne doit déjà s’être connectée au site. Le profil démarre en brouillon : elle le remplit puis le soumet.
        </p>
      </form>
      {loading && <p className="py-6 text-sm text-muted-foreground">Chargement…</p>}
      {error && <p role="alert" className="py-6 text-sm">Impossible de charger les coachs ({error.message}).</p>}
      {data?.length === 0 && <p className="py-6 text-sm text-muted-foreground">Aucun coach pour l’instant.</p>}
      <ul className="mt-4 divide-y divide-border">
        {data?.map((coach) => (
          <li key={coach.id} className="py-3">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                className="flex items-center gap-1 font-medium"
                aria-expanded={open === coach.id}
                onClick={() => setOpen(open === coach.id ? null : coach.id)}
              >
                {open === coach.id ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                {coach.display_name}
              </button>
              <span className="text-xs text-muted-foreground">/coaching/{coach.slug}</span>
              <select
                className={`${selectClass} ml-auto`}
                aria-label={`Statut de ${coach.display_name}`}
                value={coach.status}
                onChange={(e) => update(coach, { status: e.target.value as CoachAdmin["status"] })}
              >
                {Object.entries(STATUS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
              <select
                className={selectClass}
                aria-label={`Statut d’emploi de ${coach.display_name}`}
                value={coach.employment_type}
                onChange={(e) => update(coach, { employment_type: e.target.value as CoachAdmin["employment_type"] })}
              >
                <option value="independent">Indépendant</option>
                <option value="structure_employee">Salarié de la structure</option>
              </select>
              <label className="flex items-center gap-1 text-sm">
                <input type="checkbox" checked={coach.is_cercle_member} onChange={(e) => update(coach, { is_cercle_member: e.target.checked })} />
                Badge « Membre du Cercle »
              </label>
            </div>
            {open === coach.id && <CoachReferences coach={coach} />}
          </li>
        ))}
      </ul>
    </section>
  );
}

const SETTING_FIELDS: { key: keyof CoachingSettings; label: string; hint?: string; percent?: boolean; cents?: boolean }[] = [
  { key: "commission_bp", label: "Commission du Cercle (%)", hint: "Prélevée sur le prix du coach. Copiée sur chaque séance : changer le taux ne touche pas les séances existantes.", percent: true },
  { key: "min_age", label: "Âge minimum (ans)" },
  { key: "min_notice_hours", label: "Délai minimum avant une séance (heures)" },
  { key: "booking_horizon_days", label: "Réservation possible jusqu’à (jours)" },
  { key: "slot_step_minutes", label: "Pas des créneaux (minutes)" },
  { key: "max_active_bookings", label: "Séances à venir max par élève" },
  { key: "guardian_hold_hours", label: "Créneau gardé pour l’accord parental (heures)" },
  { key: "hold_minutes", label: "Créneau gardé pendant un paiement (minutes)" },
  { key: "free_cancel_hours", label: "Annulation gratuite jusqu’à (heures avant)" },
  { key: "price_min_cents", label: "Prix minimum d’une offre (euros)", cents: true },
  { key: "price_max_cents", label: "Prix maximum d’une offre (euros, 0 = sans plafond)", cents: true },
];

function SettingsForm({ initial, onSaved }: { initial: CoachingSettings; onSaved: () => void }) {
  const { notify } = useToast();
  const [values, setValues] = useState(initial);
  const [saving, setSaving] = useState(false);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      await adminSaveSettings(values);
      notify("Réglages enregistrés.");
      onSaved();
    } catch (error) {
      notify(message(error), "error");
    } finally {
      setSaving(false);
    }
  };
  return (
    <form className="mt-4 grid max-w-3xl gap-4 sm:grid-cols-2" onSubmit={save}>
      {SETTING_FIELDS.map(({ key, label, hint, percent, cents }) => (
        <label key={key} className="grid gap-1 text-sm">
          {label}
          <input
            type="number"
            min={0}
            step={percent || cents ? "0.01" : "1"}
            className={selectClass}
            value={percent ? values[key] / 100 : cents ? values[key] / 100 : values[key]}
            onChange={(e) =>
              setValues({
                ...values,
                [key]: percent || cents ? Math.round(Number(e.target.value) * 100) : Number(e.target.value),
              })
            }
          />
          {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
        </label>
      ))}
      <div className="sm:col-span-2">
        <Button type="submit" disabled={saving}>
          {saving ? "Enregistrement…" : "Enregistrer les réglages"}
        </Button>
      </div>
    </form>
  );
}

function SettingsSection() {
  const { data, loading, reload } = useAsync(adminFetchSettings, []);
  return (
    <section className="mt-12">
      <h2 className="font-display text-2xl">Réglages</h2>
      {loading && <p className="py-6 text-sm text-muted-foreground">Chargement…</p>}
      {data && <SettingsForm key={JSON.stringify(data)} initial={data} onSaved={reload} />}
    </section>
  );
}

function BookingsSection() {
  const { notify } = useToast();
  const { data, loading, reload } = useAsync(adminListBookings, []);
  return (
    <section className="mt-12">
      <h2 className="font-display text-2xl">Dernières séances</h2>
      {loading && <p className="py-6 text-sm text-muted-foreground">Chargement…</p>}
      {data?.length === 0 && <p className="py-6 text-sm text-muted-foreground">Aucune séance.</p>}
      <ul className="mt-4 divide-y divide-border text-sm">
        {data?.map((booking) => (
          <li key={booking.id} className="flex flex-wrap items-center gap-3 py-2">
            <span className="w-44">{formatDateTime(booking.starts_at, "fr")}</span>
            <span>
              {booking.coach_name} ← {booking.student_name} · {booking.offer_title} · {formatPrice(booking.price_cents, "fr", "Gratuit")}
              {booking.commission_cents ? ` (commission ${formatPrice(booking.commission_cents, "fr", "")})` : ""}
            </span>
            <span className="ml-auto text-muted-foreground">{booking.status}</span>
            {["awaiting_guardian", "pending_coach", "awaiting_payment", "confirmed"].includes(booking.status) &&
              new Date(booking.starts_at) > new Date() && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    if (!window.confirm("Annuler cette séance ?")) return;
                    try {
                      await adminCancelBooking(booking.id);
                      reload();
                    } catch (error) {
                      notify(message(error), "error");
                    }
                  }}
                >
                  Annuler
                </Button>
              )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function AdminCoaching() {
  return (
    <section>
      <h1 className="font-display text-4xl">Coaching</h1>
      <BrushUnderline className="mt-1 h-2 w-24 text-primary" />
      <CoachesSection />
      <SettingsSection />
      <BookingsSection />
    </section>
  );
}
