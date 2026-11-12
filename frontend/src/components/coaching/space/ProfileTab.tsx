import { useState, type FormEvent } from "react";
import { ArrowDown, ArrowUp, BadgeCheck, Lock, Plus, Send, Trash2 } from "lucide-react";
import { ImageField } from "@/components/admin/ImageField";
import { useToast } from "@/components/feedback/Toast";
import { ApiError } from "@/data/http";
import {
  COACH_LINK_KINDS,
  COACH_ROLES,
  saveCoachProfile,
  saveMethod,
  saveReferences,
  submitForReview,
  uploadCoachMedia,
  type CoachLinkKind,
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
const LINK_LABELS: Record<CoachLinkKind, string> = { website: "Site web", instagram: "Instagram", x: "X (Twitter)", youtube: "YouTube", twitch: "Twitch", tiktok: "TikTok" };
const AUDIENCE_IDEAS = ["Ranked (solo/duo)", "Débutants", "Tournois amateurs", "Compétition semi-pro", "Équipes", "Coachs en formation"];

/** Liste d'étiquettes libres (spécialités, public visé, joueurs accompagnés) : saisie + Entrée. */
function TagInput({
  label,
  hint,
  values,
  onChange,
  max,
  maxLength,
  placeholder,
  ideas = [],
}: {
  label: string;
  hint?: string;
  values: string[];
  onChange: (values: string[]) => void;
  max: number;
  maxLength: number;
  placeholder: string;
  ideas?: string[];
}) {
  const [draft, setDraft] = useState("");
  const add = (raw: string) => {
    const value = raw.trim();
    if (value && !values.some((v) => v.toLowerCase() === value.toLowerCase()) && values.length < max) onChange([...values, value]);
    setDraft("");
  };
  const suggestions = ideas.filter((idea) => !values.some((v) => v.toLowerCase() === idea.toLowerCase()));
  return (
    <div className="co-field">
      {label}
      <div className="cs-chips">
        {values.map((item) => (
          <button key={item} type="button" className="cs-chip" aria-pressed="true" aria-label={`Retirer ${item}`} onClick={() => onChange(values.filter((v) => v !== item))}>
            {item} ×
          </button>
        ))}
        {values.length < max &&
          suggestions.map((idea) => (
            <button key={idea} type="button" className="cs-chip" aria-pressed="false" onClick={() => add(idea)}>
              + {idea}
            </button>
          ))}
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <input value={draft} maxLength={maxLength} placeholder={placeholder} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add(draft))} />
        <button type="button" className="co-btn-sm" onClick={() => add(draft)} disabled={!draft.trim() || values.length >= max}>
          <Plus aria-hidden="true" />
          Ajouter
        </button>
      </div>
      {hint && <small>{hint}</small>}
    </div>
  );
}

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
    audience: coach.audience,
    players_coached: coach.players_coached,
    prerequisites: coach.prerequisites,
    links: coach.links,
    location: coach.location,
    timezone: coach.timezone,
    buffer_minutes: coach.buffer_minutes,
    photo_url: coach.photo_url,
    banner_url: coach.banner_url,
    siret: coach.siret,
    discord_private: coach.discord_private,
    visio_url: coach.visio_url,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const zones = [...new Set([form.timezone, browserTimeZone(), ...TIMEZONES])];
  const set = <K extends keyof ProfileInput>(key: K, value: ProfileInput[K]) => setForm((f) => ({ ...f, [key]: value }));

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      onChange(
        await saveCoachProfile({
          ...form,
          siret: form.siret?.replace(/\s/g, "") || null,
          links: form.links.filter((link) => link.url.trim()).map((link) => ({ ...link, url: link.url.trim() })),
        }),
      );
      notify("Profil enregistré.");
    } catch (failure) {
      if (failure instanceof ApiError) setErrors(failure.fields);
      notify(failure instanceof Error ? failure.message : "Enregistrement impossible.", "error");
    } finally {
      setBusy(false);
    }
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
        <div className="cs-two">
          <div>
            <ImageField id="coach-photo" label="Photo (facultatif)" hint="Carré, visage bien visible" value={form.photo_url ?? ""} onChange={(v) => set("photo_url", v || null)} previewAlt="Aperçu de la photo" previewClassName="aspect-square w-28 rounded-full object-cover" uploader={uploadCoachMedia} guide={false} error={errors.photo_url} />
            {coach.account_avatar && !form.photo_url && (
              <div className="cs-default-photo">
                <img src={coach.account_avatar} alt="" referrerPolicy="no-referrer" />
                <small>Par défaut, c’est la photo de ton compte du site. Importe une photo seulement si tu en veux une autre.</small>
              </div>
            )}
            {coach.account_avatar && form.photo_url && (
              <button type="button" className="co-btn-sm" style={{ marginTop: 8 }} onClick={() => set("photo_url", null)}>
                Revenir à la photo de mon compte
              </button>
            )}
          </div>
          <ImageField id="coach-banner" label="Bannière (facultatif)" hint="Format large, 1600 x 600 conseillé" value={form.banner_url ?? ""} onChange={(v) => set("banner_url", v || null)} previewAlt="Aperçu de la bannière" previewClassName="aspect-[16/6] w-full object-cover" uploader={uploadCoachMedia} guide={false} error={errors.banner_url} />
        </div>
        <label className="co-field">
          Présentation
          <textarea rows={6} maxLength={4000} value={form.bio ?? ""} onChange={(e) => set("bio", e.target.value)} />
          <small>{(form.bio ?? "").length} / 4000</small>
        </label>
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
        <TagInput label="Spécialités" values={form.specialties} onChange={(v) => set("specialties", v)} max={8} maxLength={40} placeholder="Ex. : macro-jeu, mental, draft…" />
        <TagInput
          label="Pour qui"
          hint="Les joueurs que tu accompagnes le mieux (niveau, type de compétition)."
          values={form.audience}
          onChange={(v) => set("audience", v)}
          max={6}
          maxLength={40}
          placeholder="Ex. : Ranked, tournois amateurs…"
          ideas={AUDIENCE_IDEAS}
        />
        <TagInput
          label="Joueurs accompagnés"
          hint="Des joueurs connus que tu as coachés, avec leur équipe si tu veux. Mets seulement ceux qui sont d’accord pour être cités."
          values={form.players_coached}
          onChange={(v) => set("players_coached", v)}
          max={12}
          maxLength={60}
          placeholder="Ex. : Kamiloo (KC Blue)"
        />
        <label className="co-field">
          Avant ta séance
          <textarea
            rows={3}
            maxLength={600}
            value={form.prerequisites ?? ""}
            placeholder="Ex. : avoir un compte League of Legends actif ; préparer deux replays récents et tes objectifs."
            onChange={(e) => set("prerequisites", e.target.value)}
          />
          <small>Affiché à l’élève au moment de réserver, une fois l’offre choisie. {(form.prerequisites ?? "").length} / 600</small>
        </label>
        <div className="co-field">
          Liens publics
          {form.links.map((link, index) => (
            <div key={index} style={{ display: "flex", gap: 8 }}>
              <select
                value={link.kind}
                aria-label="Type de lien"
                style={{ width: "auto" }}
                onChange={(e) => set("links", form.links.map((l, i) => (i === index ? { ...l, kind: e.target.value as CoachLinkKind } : l)))}
              >
                {COACH_LINK_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {LINK_LABELS[kind]}
                  </option>
                ))}
              </select>
              <input
                type="url"
                maxLength={500}
                value={link.url}
                placeholder="https://…"
                aria-label="Adresse du lien"
                aria-invalid={Boolean(errors.links)}
                onChange={(e) => set("links", form.links.map((l, i) => (i === index ? { ...l, url: e.target.value } : l)))}
              />
              <button type="button" className="co-btn-sm" aria-label="Retirer ce lien" onClick={() => set("links", form.links.filter((_, i) => i !== index))}>
                <Trash2 aria-hidden="true" />
              </button>
            </div>
          ))}
          <div>
            <button type="button" className="co-btn-sm" disabled={form.links.length >= 6} onClick={() => set("links", [...form.links, { kind: "website", url: "" }])}>
              <Plus aria-hidden="true" />
              Ajouter un lien
            </button>
          </div>
          <small className={errors.links ? "text-primary" : undefined}>
            {errors.links ? `Lien invalide : ${errors.links}` : "Site, Instagram, YouTube… (6 au plus). Visibles par tous, contrairement à ton Discord et ton lien de visio."}
          </small>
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
