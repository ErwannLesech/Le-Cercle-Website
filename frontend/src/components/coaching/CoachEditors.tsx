import { useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useToast } from "@/components/feedback/Toast";
import {
  COACH_ROLES,
  addException,
  deleteException,
  deleteOffer,
  fetchAvailability,
  formatDateTime,
  formatDuration,
  formatPrice,
  saveCoachProfile,
  saveOffer,
  saveRules,
  type Availability,
  type CoachProfileInput,
  type CoachSelf,
  type Offer,
  type OfferInput,
  type ReferenceInput,
  type RuleInput,
} from "@/data/coaching";
import { useAsync } from "@/hooks/useAsync";

/*
  Éditeurs de l'espace du coach (profil, offres, disponibilités). L'espace du coach est en français,
  comme l'administration. Chaque éditeur enregistre d'un bloc, comme l'API (PUT du profil, remplacement
  de la semaine type).
*/

const ROLE_LABEL: Record<string, string> = { top: "Top", jungle: "Jungle", mid: "Mid", adc: "ADC", support: "Support" };
const WEEKDAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const REFERENCE_KINDS: Record<ReferenceInput["kind"], string> = {
  achievement: "Palmarès",
  team_coached: "Équipe coachée",
  experience: "Expérience",
};

const splitList = (value: string) =>
  value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
const orNull = (value: string) => value.trim() || null;
const message = (error: unknown) => (error instanceof Error ? error.message : "Une erreur est survenue.");

// --- Profil ----------------------------------------------------------------------------

export function ProfileEditor({ coach, onSaved }: { coach: CoachSelf; onSaved: (coach: CoachSelf) => void }) {
  const { notify } = useToast();
  const [form, setForm] = useState<CoachProfileInput>({
    display_name: coach.display_name,
    headline: coach.headline,
    headline_en: coach.headline_en,
    bio: coach.bio,
    bio_en: coach.bio_en,
    photo_url: coach.photo_url,
    banner_url: coach.banner_url,
    intro_video_url: coach.intro_video_url,
    languages: coach.languages,
    roles: coach.roles,
    specialties: coach.specialties,
    timezone: coach.timezone,
    auto_confirm: coach.auto_confirm,
    meeting_url: coach.meeting_url,
    siret: coach.siret,
    legal_name: coach.legal_name,
    references: coach.references.map(({ kind, title, organisation, placement, year, url }) => ({
      kind,
      title,
      organisation,
      placement,
      year,
      url,
    })),
  });
  const [languagesText, setLanguagesText] = useState(coach.languages.join(", "));
  const [specialtiesText, setSpecialtiesText] = useState(coach.specialties.join(", "));
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof CoachProfileInput>(key: K, value: CoachProfileInput[K]) =>
    setForm((previous) => ({ ...previous, [key]: value }));
  const setReference = (index: number, patch: Partial<ReferenceInput>) =>
    set(
      "references",
      form.references.map((reference, position) => (position === index ? { ...reference, ...patch } : reference)),
    );

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      onSaved(
        await saveCoachProfile({
          ...form,
          languages: splitList(languagesText).map((code) => code.toLowerCase()),
          specialties: splitList(specialtiesText),
        }),
      );
      notify("Profil enregistré.");
    } catch (error) {
      notify(message(error), "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="co-fields" onSubmit={submit} style={{ maxWidth: 760 }}>
      <label>
        Nom affiché
        <input required maxLength={80} value={form.display_name} onChange={(e) => set("display_name", e.target.value)} />
      </label>
      <label>
        Accroche (FR)
        <input maxLength={160} value={form.headline ?? ""} onChange={(e) => set("headline", orNull(e.target.value))} />
      </label>
      <label>
        Accroche (EN, facultative)
        <input maxLength={160} value={form.headline_en ?? ""} onChange={(e) => set("headline_en", orNull(e.target.value))} />
      </label>
      <label>
        Présentation (FR)
        <textarea rows={6} maxLength={4000} value={form.bio ?? ""} onChange={(e) => set("bio", orNull(e.target.value))} />
      </label>
      <label>
        Présentation (EN, facultative)
        <textarea rows={4} maxLength={4000} value={form.bio_en ?? ""} onChange={(e) => set("bio_en", orNull(e.target.value))} />
      </label>
      <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
        <legend style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>Postes coachés</legend>
        <div className="co-tags">
          {COACH_ROLES.map((role) => (
            <button
              key={role}
              type="button"
              className="chip"
              aria-pressed={form.roles.includes(role)}
              onClick={() =>
                set("roles", form.roles.includes(role) ? form.roles.filter((r) => r !== role) : [...form.roles, role])
              }
            >
              {ROLE_LABEL[role]}
            </button>
          ))}
        </div>
      </fieldset>
      <label>
        Langues (codes séparés par des virgules : fr, en)
        <input value={languagesText} onChange={(e) => setLanguagesText(e.target.value)} />
      </label>
      <label>
        Spécialités (séparées par des virgules : macro, vision, laning…)
        <input value={specialtiesText} onChange={(e) => setSpecialtiesText(e.target.value)} />
      </label>
      <label>
        Photo (adresse https://, sinon ton avatar Discord)
        <input type="url" value={form.photo_url ?? ""} onChange={(e) => set("photo_url", orNull(e.target.value))} />
      </label>
      <label>
        Bannière (adresse https://)
        <input type="url" value={form.banner_url ?? ""} onChange={(e) => set("banner_url", orNull(e.target.value))} />
      </label>
      <label>
        Vidéo de présentation (adresse https://)
        <input type="url" value={form.intro_video_url ?? ""} onChange={(e) => set("intro_video_url", orNull(e.target.value))} />
      </label>
      <label>
        Lien de visio des séances (Discord, Meet…)
        <input type="url" value={form.meeting_url ?? ""} onChange={(e) => set("meeting_url", orNull(e.target.value))} />
        <span className="hint">Donné à l’élève une fois la séance confirmée.</span>
      </label>
      <label>
        Fuseau horaire de tes disponibilités
        <input required value={form.timezone} onChange={(e) => set("timezone", e.target.value)} />
        <span className="hint">Format IANA, par exemple Europe/Paris.</span>
      </label>
      <label className="co-check">
        <input type="checkbox" checked={form.auto_confirm} onChange={(e) => set("auto_confirm", e.target.checked)} />
        <span>Confirmer automatiquement les réservations (sinon, tu valides chaque demande).</span>
      </label>

      <h3 style={{ font: "400 24px var(--display)", margin: "18px 0 0" }}>Statut professionnel</h3>
      <label>
        SIRET (14 chiffres)
        <input value={form.siret ?? ""} onChange={(e) => set("siret", orNull(e.target.value))} />
        <span className="hint">
          Obligatoire pour les coachs indépendants. Le numéro n’est pas affiché : seule la mention « Indépendant déclaré » l’est.
        </span>
      </label>
      <label>
        Nom d’exercice (affiché sur ton profil)
        <input maxLength={160} value={form.legal_name ?? ""} onChange={(e) => set("legal_name", orNull(e.target.value))} />
      </label>

      <h3 style={{ font: "400 24px var(--display)", margin: "18px 0 0" }}>Palmarès, équipes coachées, expérience</h3>
      <p className="hint">Un administrateur du Cercle peut marquer une ligne « vérifiée ». Modifier une ligne retire cette vérification.</p>
      {form.references.map((reference, index) => (
        <div key={index} className="co-guardian">
          <label>
            Type
            <select
              className="co-select"
              value={reference.kind}
              onChange={(e) => setReference(index, { kind: e.target.value as ReferenceInput["kind"] })}
            >
              {Object.entries(REFERENCE_KINDS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Titre
            <input required maxLength={160} value={reference.title} onChange={(e) => setReference(index, { title: e.target.value })} />
          </label>
          <label>
            Équipe ou organisation
            <input maxLength={120} value={reference.organisation ?? ""} onChange={(e) => setReference(index, { organisation: orNull(e.target.value) })} />
          </label>
          <label>
            Résultat (place, division…)
            <input maxLength={60} value={reference.placement ?? ""} onChange={(e) => setReference(index, { placement: orNull(e.target.value) })} />
          </label>
          <label>
            Année
            <input
              type="number"
              min={2000}
              max={2100}
              value={reference.year ?? ""}
              onChange={(e) => setReference(index, { year: e.target.value ? Number(e.target.value) : null })}
            />
          </label>
          <label>
            Lien de preuve (adresse https://)
            <input type="url" value={reference.url ?? ""} onChange={(e) => setReference(index, { url: orNull(e.target.value) })} />
          </label>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => set("references", form.references.filter((_, position) => position !== index))}
          >
            <Trash2 size={16} aria-hidden="true" /> Retirer cette ligne
          </button>
        </div>
      ))}
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={() => set("references", [...form.references, { kind: "achievement", title: "", organisation: null, placement: null, year: null, url: null }])}
      >
        <Plus size={16} aria-hidden="true" /> Ajouter une ligne
      </button>

      <button type="submit" className="btn btn-ink" disabled={saving}>
        {saving ? "Enregistrement…" : "Enregistrer le profil"}
      </button>
    </form>
  );
}

// --- Offres ----------------------------------------------------------------------------

const EMPTY_OFFER: OfferInput = {
  title: "",
  title_en: null,
  description: null,
  description_en: null,
  format: "individual",
  duration_minutes: 60,
  price_cents: 0,
  series_size: 1,
  series_interval_days: 7,
  is_active: true,
  sort_order: 0,
};

function OfferForm({ initial, id, onDone }: { initial: OfferInput; id?: string; onDone: () => void }) {
  const { notify } = useToast();
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof OfferInput>(key: K, value: OfferInput[K]) => setForm((p) => ({ ...p, [key]: value }));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      await saveOffer(form, id);
      notify("Offre enregistrée.");
      onDone();
    } catch (error) {
      notify(message(error), "error");
    } finally {
      setSaving(false);
    }
  };
  return (
    <form className="co-fields co-guardian" onSubmit={submit}>
      <label>
        Titre
        <input required maxLength={120} value={form.title} onChange={(e) => set("title", e.target.value)} />
      </label>
      <label>
        Titre (EN, facultatif)
        <input maxLength={120} value={form.title_en ?? ""} onChange={(e) => set("title_en", orNull(e.target.value))} />
      </label>
      <label>
        Description
        <textarea rows={3} maxLength={2000} value={form.description ?? ""} onChange={(e) => set("description", orNull(e.target.value))} />
      </label>
      <label>
        Description (EN, facultative)
        <textarea rows={2} maxLength={2000} value={form.description_en ?? ""} onChange={(e) => set("description_en", orNull(e.target.value))} />
      </label>
      <label>
        Durée (minutes)
        <input type="number" required min={15} max={480} step={15} value={form.duration_minutes} onChange={(e) => set("duration_minutes", Number(e.target.value))} />
      </label>
      <label>
        Prix (euros)
        <input
          type="number"
          min={0}
          step="0.01"
          value={form.price_cents / 100}
          onChange={(e) => set("price_cents", Math.round(Number(e.target.value) * 100))}
        />
        <span className="hint">Les séances sont gratuites pendant la phase de test : le paiement n’est pas encore ouvert.</span>
      </label>
      <label>
        Nombre de séances (1 = séance seule, plus = série réservée d’un coup)
        <input type="number" min={1} max={20} value={form.series_size} onChange={(e) => set("series_size", Number(e.target.value))} />
      </label>
      {form.series_size > 1 && (
        <label>
          Intervalle entre les séances (jours)
          <input type="number" min={1} max={60} value={form.series_interval_days} onChange={(e) => set("series_interval_days", Number(e.target.value))} />
        </label>
      )}
      <label className="co-check">
        <input type="checkbox" checked={form.is_active} onChange={(e) => set("is_active", e.target.checked)} />
        <span>Offre visible et réservable</span>
      </label>
      <div style={{ display: "flex", gap: 8 }}>
        <button type="submit" className="btn btn-ink btn-sm" disabled={saving}>
          {saving ? "Enregistrement…" : "Enregistrer"}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onDone}>
          Annuler
        </button>
      </div>
    </form>
  );
}

export function OffersEditor({ coach, onChanged }: { coach: CoachSelf; onChanged: () => void }) {
  const { notify } = useToast();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const done = () => {
    setEditing(null);
    onChanged();
  };
  const remove = async (offer: Offer) => {
    if (!window.confirm(`Supprimer l’offre « ${offer.title} » ?`)) return;
    try {
      const { result } = await deleteOffer(offer.id);
      notify(result === "deactivated" ? "Des réservations existent : l’offre est désactivée, pas supprimée." : "Offre supprimée.");
      onChanged();
    } catch (error) {
      notify(message(error), "error");
    }
  };
  return (
    <div style={{ maxWidth: 760, display: "flex", flexDirection: "column", gap: 14 }}>
      {coach.offers.length === 0 && <p className="notice">Aucune offre pour l’instant.</p>}
      <ul className="co-list" style={{ marginBottom: 0 }}>
        {coach.offers.map((offer) =>
          editing === offer.id ? (
            <li key={offer.id}>
              <OfferForm initial={offer} id={offer.id} onDone={done} />
            </li>
          ) : (
            <li key={offer.id} className="co-booking" style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
              <div>
                <h3>
                  {!offer.is_active && <span className="co-status is-cancelled">Masquée</span>}
                  {offer.title}
                </h3>
                <p className="meta">
                  {formatDuration(offer.duration_minutes)} · {formatPrice(offer.price_cents, "fr", "Gratuit")}
                  {offer.series_size > 1 && ` · série de ${offer.series_size} séances`}
                </p>
              </div>
              <div className="actions">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(offer.id)}>
                  Modifier
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => remove(offer)}>
                  <Trash2 size={16} aria-label="Supprimer" />
                </button>
              </div>
            </li>
          ),
        )}
      </ul>
      {editing === "new" ? (
        <OfferForm initial={EMPTY_OFFER} onDone={done} />
      ) : (
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing("new")} style={{ alignSelf: "flex-start" }}>
          <Plus size={16} aria-hidden="true" /> Nouvelle offre
        </button>
      )}
    </div>
  );
}

// --- Disponibilités --------------------------------------------------------------------

const hhmm = (time: string) => time.slice(0, 5);

function AvailabilityForm({ data, reload }: { data: Availability; reload: () => void }) {
  const { notify } = useToast();
  const [rules, setRules] = useState<RuleInput[]>(
    data.rules.map(({ weekday, start_time, end_time, valid_from, valid_until }) => ({
      weekday,
      start_time: hhmm(start_time),
      end_time: hhmm(end_time),
      valid_from,
      valid_until,
    })),
  );
  const [saving, setSaving] = useState(false);
  const [blockStart, setBlockStart] = useState("");
  const [blockEnd, setBlockEnd] = useState("");
  const patch = (index: number, change: Partial<RuleInput>) =>
    setRules((previous) => previous.map((rule, position) => (position === index ? { ...rule, ...change } : rule)));

  const save = async () => {
    setSaving(true);
    try {
      await saveRules(rules.map((rule) => ({ ...rule, start_time: `${rule.start_time}:00`, end_time: `${rule.end_time}:00` })));
      notify("Semaine type enregistrée.");
      reload();
    } catch (error) {
      notify(message(error), "error");
    } finally {
      setSaving(false);
    }
  };
  const block = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await addException({
        kind: "block",
        starts_at: new Date(blockStart).toISOString(),
        ends_at: new Date(blockEnd).toISOString(),
        note: null,
      });
      setBlockStart("");
      setBlockEnd("");
      notify("Période bloquée.");
      reload();
    } catch (error) {
      notify(message(error), "error");
    }
  };

  return (
    <div style={{ maxWidth: 760, display: "flex", flexDirection: "column", gap: 28 }}>
      <section>
        <h3 style={{ font: "400 24px var(--display)", margin: "0 0 4px" }}>Semaine type</h3>
        <p className="co-tz" style={{ marginBottom: 12 }}>
          Les heures sont lues dans ton fuseau ({data.timezone}). Les élèves voient des créneaux réservables à l’intérieur de ces plages.
        </p>
        <div className="co-fields">
          {rules.map((rule, index) => (
            <div key={index} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <select
                className="co-select"
                aria-label="Jour"
                value={rule.weekday}
                onChange={(e) => patch(index, { weekday: Number(e.target.value) })}
              >
                {WEEKDAYS.map((label, day) => (
                  <option key={label} value={day}>
                    {label}
                  </option>
                ))}
              </select>
              <input type="time" aria-label="Début" required value={rule.start_time} onChange={(e) => patch(index, { start_time: e.target.value })} />
              <span aria-hidden="true">→</span>
              <input type="time" aria-label="Fin" required value={rule.end_time} onChange={(e) => patch(index, { end_time: e.target.value })} />
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRules(rules.filter((_, position) => position !== index))}>
                <Trash2 size={16} aria-label="Retirer cette plage" />
              </button>
            </div>
          ))}
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setRules([...rules, { weekday: 0, start_time: "18:00", end_time: "21:00", valid_from: null, valid_until: null }])}
            >
              <Plus size={16} aria-hidden="true" /> Ajouter une plage
            </button>
            <button type="button" className="btn btn-ink btn-sm" disabled={saving} onClick={save}>
              {saving ? "Enregistrement…" : "Enregistrer la semaine"}
            </button>
          </div>
        </div>
      </section>

      <section>
        <h3 style={{ font: "400 24px var(--display)", margin: "0 0 4px" }}>Congés et indisponibilités</h3>
        <p className="co-tz" style={{ marginBottom: 12 }}>Aucun créneau n’est proposé pendant ces périodes.</p>
        <form className="co-fields" onSubmit={block} style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end" }}>
          <label>
            Du
            <input type="datetime-local" required value={blockStart} onChange={(e) => setBlockStart(e.target.value)} />
          </label>
          <label>
            Au
            <input type="datetime-local" required value={blockEnd} onChange={(e) => setBlockEnd(e.target.value)} />
          </label>
          <button type="submit" className="btn btn-ghost btn-sm">
            Bloquer
          </button>
        </form>
        <ul className="co-list" style={{ marginTop: 14 }}>
          {data.exceptions.map((exception) => (
            <li key={exception.id} className="co-booking" style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
              <p style={{ margin: 0 }}>
                {exception.kind === "block" ? "Indisponible" : "Créneau ajouté"} : {formatDateTime(exception.starts_at, "fr")} →{" "}
                {formatDateTime(exception.ends_at, "fr")}
              </p>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={async () => {
                  await deleteException(exception.id);
                  reload();
                }}
              >
                <Trash2 size={16} aria-label="Retirer" />
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export function AvailabilityEditor() {
  const { data, error, loading, reload } = useAsync(fetchAvailability, []);
  if (loading) return <p role="status">Chargement…</p>;
  if (error || !data) return <p role="alert">Impossible de charger les disponibilités.</p>;
  // `key` : le formulaire repart des données serveur après chaque enregistrement.
  return <AvailabilityForm key={JSON.stringify(data.rules)} data={data} reload={reload} />;
}
