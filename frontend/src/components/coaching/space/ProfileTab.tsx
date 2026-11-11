import { useState, type FormEvent } from "react";
import { ArrowDown, ArrowUp, BadgeCheck, Lock, Plus, Send, Trash2 } from "lucide-react";
import { ImageField } from "@/components/admin/ImageField";
import { useToast } from "@/components/feedback/Toast";
import { ApiError } from "@/data/http";
import {
  COACH_ROLES,
  saveCoachProfile,
  saveMethod,
  saveReferences,
  submitForReview,
  uploadCoachMedia,
  type CoachSpaceData,
  type MethodStep,
  type ProfileInput,
  type ReferenceInput,
} from "@/data/coaching";
import { browserTimeZone } from "@/lib/coachingTime";

const ROLE_LABELS: Record<string, string> = { top: "Top", jungle: "Jungle", mid: "Mid", adc: "ADC", support: "Support" };
const LANGUAGES: [string, string][] = [
  ["fr", "Français"],
  ["en", "Anglais"],
  ["es", "Espagnol"],
  ["de", "Allemand"],
  ["it", "Italien"],
  ["pt", "Portugais"],
  ["nl", "Néerlandais"],
  ["pl", "Polonais"],
  ["ar", "Arabe"],
  ["tr", "Turc"],
  ["ko", "Coréen"],
];
const TIMEZONES = ["Europe/Paris", "Europe/Brussels", "Europe/Zurich", "Europe/London", "Europe/Madrid", "America/Montreal", "Indian/Reunion", "America/Martinique", "Pacific/Noumea"];

function move<T>(list: T[], index: number, delta: number): T[] {
  const next = [...list];
  const target = index + delta;
  if (target < 0 || target >= list.length) return list;
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function ProfileTab({ space, onChange }: { space: CoachSpaceData; onChange: (data: CoachSpaceData) => void }) {
  const { notify } = useToast();
  const coach = space.coach;
  const [form, setForm] = useState<ProfileInput>({
    display_name: coach.display_name,
    tagline: coach.tagline,
    bio: coach.bio,
    roles: coach.roles,
    languages: coach.languages,
    specialties: coach.specialties,
    location: coach.location,
    timezone: coach.timezone,
    buffer_minutes: coach.buffer_minutes,
    photo_url: coach.photo_url,
    banner_url: coach.banner_url,
    siret: coach.siret,
    discord_private: coach.discord_private,
    visio_url: coach.visio_url,
  });
  const [specialty, setSpecialty] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const zones = [...new Set([form.timezone, browserTimeZone(), ...TIMEZONES])];
  const set = <K extends keyof ProfileInput>(key: K, value: ProfileInput[K]) => setForm((f) => ({ ...f, [key]: value }));

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      onChange(await saveCoachProfile({ ...form, siret: form.siret?.replace(/\s/g, "") || null }));
      notify("Profil enregistré.");
    } catch (failure) {
      if (failure instanceof ApiError) setErrors(failure.fields);
      notify(failure instanceof Error ? failure.message : "Enregistrement impossible.", "error");
    } finally {
      setBusy(false);
    }
  };

  const addSpecialty = () => {
    const value = specialty.trim();
    if (value && !form.specialties.includes(value) && form.specialties.length < 8) set("specialties", [...form.specialties, value]);
    setSpecialty("");
  };

  return (
    <div className="cs-panel">
      <form className="cs-box" onSubmit={save} aria-labelledby="pf-title">
        <header>
          <div>
            <h2 id="pf-title">Ma fiche</h2>
            <p className="lead">Ce que voient les élèves sur ton profil. Les champs marqués d’un cadenas restent privés.</p>
          </div>
          <button type="submit" className="co-btn-sm accent" disabled={busy}>
            {busy ? "Enregistrement…" : "Enregistrer"}
          </button>
        </header>
        <div className="cs-two">
          <label className="co-field">
            Nom affiché
            <input required maxLength={64} value={form.display_name} aria-invalid={Boolean(errors.display_name)} onChange={(e) => set("display_name", e.target.value)} />
            {errors.display_name && <small className="text-primary">{errors.display_name}</small>}
          </label>
          <label className="co-field">
            Accroche
            <input maxLength={160} value={form.tagline ?? ""} placeholder="Ex. : Ex-joueur LFL, spécialiste du macro-jeu" onChange={(e) => set("tagline", e.target.value)} />
          </label>
        </div>
        <label className="co-field">
          Présentation
          <textarea rows={6} maxLength={4000} value={form.bio ?? ""} onChange={(e) => set("bio", e.target.value)} />
          <small>{(form.bio ?? "").length} / 4000</small>
        </label>
        <div className="cs-two">
          <ImageField id="coach-photo" label="Photo" hint="Carré, visage bien visible" value={form.photo_url ?? ""} onChange={(v) => set("photo_url", v || null)} previewAlt="Aperçu de la photo" previewClassName="aspect-square w-28 rounded-full object-cover" uploader={uploadCoachMedia} guide={false} error={errors.photo_url} />
          <ImageField id="coach-banner" label="Bannière" hint="Format large, 1600 x 600 conseillé" value={form.banner_url ?? ""} onChange={(v) => set("banner_url", v || null)} previewAlt="Aperçu de la bannière" previewClassName="aspect-[16/6] w-full object-cover" uploader={uploadCoachMedia} guide={false} error={errors.banner_url} />
        </div>
        <fieldset className="co-checks">
          <legend className="co-legend-title">Postes</legend>
          <div className="cs-chips">
            {COACH_ROLES.map((role) => (
              <button key={role} type="button" className="cs-chip" aria-pressed={form.roles.includes(role)} onClick={() => set("roles", form.roles.includes(role) ? form.roles.filter((r) => r !== role) : [...form.roles, role])}>
                {ROLE_LABELS[role]}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset className="co-checks">
          <legend className="co-legend-title">Langues</legend>
          <div className="cs-chips">
            {LANGUAGES.map(([code, label]) => (
              <button key={code} type="button" className="cs-chip" aria-pressed={form.languages.includes(code)} onClick={() => set("languages", form.languages.includes(code) ? form.languages.filter((l) => l !== code) : [...form.languages, code])}>
                {label}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="co-field">
          Spécialités
          <div className="cs-chips">
            {form.specialties.map((item) => (
              <button key={item} type="button" className="cs-chip" aria-pressed="true" aria-label={`Retirer ${item}`} onClick={() => set("specialties", form.specialties.filter((s) => s !== item))}>
                {item} ×
              </button>
            ))}
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <input value={specialty} maxLength={40} placeholder="Ex. : macro-jeu, mental, draft…" onChange={(e) => setSpecialty(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addSpecialty())} />
            <button type="button" className="co-btn-sm" onClick={addSpecialty} disabled={!specialty.trim() || form.specialties.length >= 8}>
              <Plus aria-hidden="true" />
              Ajouter
            </button>
          </div>
        </div>
        <div className="cs-three">
          <label className="co-field">
            Localisation
            <input maxLength={80} value={form.location ?? ""} placeholder="Ex. : Lille, à distance" onChange={(e) => set("location", e.target.value)} />
          </label>
          <label className="co-field">
            Fuseau horaire
            <select value={form.timezone} onChange={(e) => set("timezone", e.target.value)}>
              {zones.map((zone) => (
                <option key={zone} value={zone}>
                  {zone}
                </option>
              ))}
            </select>
            <small>Ton agenda est saisi dans ce fuseau.</small>
          </label>
          <label className="co-field">
            Pause après chaque séance
            <select value={form.buffer_minutes} onChange={(e) => set("buffer_minutes", Number(e.target.value))}>
              {[0, 5, 10, 15, 20, 30, 45, 60].map((m) => (
                <option key={m} value={m}>
                  {m ? `${m} min` : "Aucune"}
                </option>
              ))}
            </select>
          </label>
        </div>
        <h3>
          <Lock aria-hidden="true" className="inline size-4 align-[-2px]" /> Privé
        </h3>
        <div className="cs-three">
          <label className="co-field">
            SIRET
            <input inputMode="numeric" maxLength={20} value={form.siret ?? ""} aria-invalid={Boolean(errors.siret)} onChange={(e) => set("siret", e.target.value)} />
            <small className={errors.siret ? "text-primary" : undefined}>{errors.siret ?? "Obligatoire pour encaisser. Jamais affiché."}</small>
          </label>
          <label className="co-field">
            Pseudo Discord
            <input maxLength={64} value={form.discord_private ?? ""} onChange={(e) => set("discord_private", e.target.value)} />
            <small>Donné à l’élève après paiement.</small>
          </label>
          <label className="co-field">
            Lien de visio
            <input type="url" maxLength={500} value={form.visio_url ?? ""} aria-invalid={Boolean(errors.visio_url)} placeholder="https://…" onChange={(e) => set("visio_url", e.target.value)} />
            <small className={errors.visio_url ? "text-primary" : undefined}>{errors.visio_url ?? "Donné à l’élève après paiement."}</small>
          </label>
        </div>
      </form>

      <ReferencesEditor space={space} onChange={onChange} />
      <MethodEditor space={space} onChange={onChange} />

      {coach.status === "draft" && (
        <section className="cs-box">
          <header>
            <div>
              <h2>Demander la validation</h2>
              <p className="lead">Quand ta fiche, tes offres et tes premières disponibilités sont prêtes, l’équipe du Cercle relit ton profil et l’active.</p>
            </div>
            <button
              type="button"
              className="co-btn-sm accent"
              onClick={async () => {
                try {
                  onChange(await submitForReview());
                  notify("Demande envoyée à l’équipe du Cercle.");
                } catch (failure) {
                  notify(failure instanceof Error ? failure.message : "Demande impossible.", "error");
                }
              }}
            >
              <Send aria-hidden="true" />
              Envoyer
            </button>
          </header>
        </section>
      )}
    </div>
  );
}

function ReferencesEditor({ space, onChange }: { space: CoachSpaceData; onChange: (data: CoachSpaceData) => void }) {
  const { notify } = useToast();
  const [items, setItems] = useState<(ReferenceInput & { verified?: boolean })[]>(
    space.references.map((r) => ({ id: r.id, team_or_org: r.team_or_org, role: r.role, period: r.period, result: r.result, url: r.url, verified: r.verified })),
  );
  const [busy, setBusy] = useState(false);
  const update = (index: number, patch: Partial<ReferenceInput>) =>
    setItems((list) => list.map((item, i) => (i === index ? { ...item, ...patch, verified: false } : item)));

  const save = async () => {
    setBusy(true);
    try {
      const result = await saveReferences(
        items.map((item) => ({
          id: item.id,
          team_or_org: item.team_or_org,
          role: item.role || null,
          period: item.period || null,
          result: item.result || null,
          url: item.url || null,
        })),
      );
      onChange(result);
      setItems(result.references.map((r) => ({ id: r.id, team_or_org: r.team_or_org, role: r.role, period: r.period, result: r.result, url: r.url, verified: r.verified })));
      notify("Parcours enregistré.");
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "Enregistrement impossible.", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="cs-box" aria-labelledby="ref-title">
      <header>
        <div>
          <h2 id="ref-title">Parcours et références</h2>
          <p className="lead">Seules les références vérifiées par l’équipe du Cercle apparaissent sur ta fiche. Modifier une référence la remet en attente de vérification.</p>
        </div>
        <button type="button" className="co-btn-sm accent" onClick={save} disabled={busy}>
          Enregistrer
        </button>
      </header>
      {items.map((item, index) => (
        <div key={item.id ?? `new-${index}`} className="cs-editable">
          <div className="head">
            {item.verified ? (
              <span className="co-status ok">
                <BadgeCheck aria-hidden="true" className="size-3.5" /> Vérifiée
              </span>
            ) : (
              <span className="co-status wait">En attente de vérification</span>
            )}
            <div className="co-badges">
              <button type="button" className="co-btn-sm" aria-label="Monter" onClick={() => setItems((l) => move(l, index, -1))}>
                <ArrowUp aria-hidden="true" />
              </button>
              <button type="button" className="co-btn-sm" aria-label="Descendre" onClick={() => setItems((l) => move(l, index, 1))}>
                <ArrowDown aria-hidden="true" />
              </button>
              <button type="button" className="co-btn-sm" aria-label="Supprimer" onClick={() => setItems((l) => l.filter((_, i) => i !== index))}>
                <Trash2 aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className="cs-three">
            <label className="co-field">
              Équipe ou structure
              <input required maxLength={120} value={item.team_or_org} onChange={(e) => update(index, { team_or_org: e.target.value })} />
            </label>
            <label className="co-field">
              Rôle
              <input maxLength={80} value={item.role ?? ""} placeholder="Head coach, analyste…" onChange={(e) => update(index, { role: e.target.value })} />
            </label>
            <label className="co-field">
              Période
              <input maxLength={60} value={item.period ?? ""} placeholder="2024 - 2025" onChange={(e) => update(index, { period: e.target.value })} />
            </label>
          </div>
          <div className="cs-two">
            <label className="co-field">
              Résultat
              <input maxLength={160} value={item.result ?? ""} placeholder="Ex. : 2e du split d’été" onChange={(e) => update(index, { result: e.target.value })} />
            </label>
            <label className="co-field">
              Lien (preuve)
              <input type="url" maxLength={500} value={item.url ?? ""} placeholder="https://…" onChange={(e) => update(index, { url: e.target.value })} />
            </label>
          </div>
        </div>
      ))}
      <button type="button" className="co-btn-sm" onClick={() => setItems((l) => [...l, { team_or_org: "", role: null, period: null, result: null, url: null, verified: false }])} disabled={items.length >= 12}>
        <Plus aria-hidden="true" />
        Ajouter une référence
      </button>
    </section>
  );
}

function MethodEditor({ space, onChange }: { space: CoachSpaceData; onChange: (data: CoachSpaceData) => void }) {
  const { notify } = useToast();
  const [steps, setSteps] = useState<MethodStep[]>(space.method_steps.map((s) => ({ title: s.title, body: s.body })));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      onChange(await saveMethod(steps.filter((s) => s.title.trim()).map((s) => ({ title: s.title.trim(), body: s.body?.trim() || null }))));
      notify("Méthode enregistrée.");
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "Enregistrement impossible.", "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="cs-box" aria-labelledby="method-title">
      <header>
        <div>
          <h2 id="method-title">Méthode</h2>
          <p className="lead">Le déroulé d’une séance, en quelques étapes.</p>
        </div>
        <button type="button" className="co-btn-sm accent" onClick={save} disabled={busy}>
          Enregistrer
        </button>
      </header>
      {steps.map((step, index) => (
        <div key={index} className="cs-editable">
          <div className="head">
            <b className="display" style={{ fontSize: 26, color: "var(--accent)" }}>
              {String(index + 1).padStart(2, "0")}
            </b>
            <div className="co-badges">
              <button type="button" className="co-btn-sm" aria-label="Monter" onClick={() => setSteps((l) => move(l, index, -1))}>
                <ArrowUp aria-hidden="true" />
              </button>
              <button type="button" className="co-btn-sm" aria-label="Descendre" onClick={() => setSteps((l) => move(l, index, 1))}>
                <ArrowDown aria-hidden="true" />
              </button>
              <button type="button" className="co-btn-sm" aria-label="Supprimer" onClick={() => setSteps((l) => l.filter((_, i) => i !== index))}>
                <Trash2 aria-hidden="true" />
              </button>
            </div>
          </div>
          <label className="co-field">
            Titre
            <input maxLength={80} value={step.title} onChange={(e) => setSteps((l) => l.map((s, i) => (i === index ? { ...s, title: e.target.value } : s)))} />
          </label>
          <label className="co-field">
            Détail
            <textarea maxLength={600} value={step.body ?? ""} onChange={(e) => setSteps((l) => l.map((s, i) => (i === index ? { ...s, body: e.target.value } : s)))} />
          </label>
        </div>
      ))}
      <button type="button" className="co-btn-sm" onClick={() => setSteps((l) => [...l, { title: "", body: null }])} disabled={steps.length >= 8}>
        <Plus aria-hidden="true" />
        Ajouter une étape
      </button>
    </section>
  );
}
