import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, ExternalLink, Trash2 } from "lucide-react";
import { ConfirmDelete } from "@/components/admin/ConfirmDelete";
import { Field, SLUG_TIP, inputClass } from "@/components/admin/Field";
import { ImageField } from "@/components/admin/ImageField";
import { IMAGE_SPECS } from "@/lib/imageSpecs";
import {
  MilestoneEditor,
  fromMilestone,
  toMilestoneInput,
  validateMilestones,
  type MilestoneForm,
} from "@/components/admin/MilestoneEditor";
import { useToast } from "@/components/feedback/Toast";
import { BrushUnderline } from "@/components/ink/Ink";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/data/http";
import { adminCreateTeam, adminDeleteTeam, adminGetTeam, adminUpdateTeam, type TeamAdmin, type TeamInput } from "@/data/teams";
import { useAsync } from "@/hooks/useAsync";
import { isImageUrl } from "@/lib/validation";
import { cn } from "@/lib/utils";

/*
  Fiche d'équipe côté administration. Seul le nom est obligatoire (étoile rouge) :
  tout le reste enrichit la page sans jamais la casser si on le laisse vide.
  La chronologie part avec l'équipe et REMPLACE l'ancienne à l'enregistrement.
*/

type Form = {
  name: string;
  slug: string;
  game: string;
  division: string;
  tagline: string;
  tagline_en: string;
  logo_url: string;
  banner_url: string;
  description: string;
  description_en: string;
  color: string;
  founded_on: string;
  sort_order: string;
  is_visible: boolean;
  milestones: MilestoneForm[];
};

const LIMITS = { name: 80, game: 60, division: 60, tagline: 120, description: 500 };

const orNull = (value: string) => value.trim() || null;

const blank = (): Form => ({
  name: "",
  slug: "",
  game: "League of Legends",
  division: "",
  tagline: "",
  tagline_en: "",
  logo_url: "",
  banner_url: "",
  description: "",
  description_en: "",
  color: "",
  founded_on: "",
  sort_order: "0",
  is_visible: true,
  milestones: [],
});

const fromTeam = (team: TeamAdmin): Form => ({
  name: team.name,
  slug: team.slug,
  game: team.game,
  division: team.division ?? "",
  tagline: team.tagline ?? "",
  tagline_en: team.tagline_en ?? "",
  logo_url: team.logo_url ?? "",
  banner_url: team.banner_url ?? "",
  description: team.description ?? "",
  description_en: team.description_en ?? "",
  color: team.color ?? "",
  founded_on: team.founded_on ?? "",
  sort_order: String(team.sort_order),
  is_visible: team.is_visible,
  milestones: team.milestones.map(fromMilestone),
});

function toInput(form: Form): TeamInput {
  return {
    name: form.name.trim(),
    // Vide = l'adresse est déduite du nom à la création, et conservée ensuite.
    slug: orNull(form.slug),
    game: form.game.trim() || "League of Legends",
    division: orNull(form.division),
    tagline: orNull(form.tagline),
    tagline_en: orNull(form.tagline_en),
    logo_url: orNull(form.logo_url),
    banner_url: orNull(form.banner_url),
    description: orNull(form.description),
    description_en: orNull(form.description_en),
    color: orNull(form.color),
    founded_on: orNull(form.founded_on),
    sort_order: Number(form.sort_order.trim() || "0"),
    is_visible: form.is_visible,
    milestones: form.milestones.map(toMilestoneInput),
  };
}

/** Contrôles avant l'envoi ; le backend revalide tout. */
function validate(form: Form): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!form.name.trim()) errors.name = "Le nom est obligatoire.";
  if (form.slug.trim() && !/^[a-z0-9-]+$/.test(form.slug.trim()))
    errors.slug = "Lettres minuscules, chiffres et tirets uniquement.";
  if (form.color.trim() && !/^#[0-9a-fA-F]{6}$/.test(form.color.trim()))
    errors.color = "Couleur attendue au format hexadécimal (#rrggbb).";
  if (form.logo_url.trim() && !isImageUrl(form.logo_url)) errors.logo_url = "Adresse invalide : elle doit commencer par https://";
  if (form.banner_url.trim() && !isImageUrl(form.banner_url))
    errors.banner_url = "Adresse invalide : elle doit commencer par https://";
  if (!/^-?\d+$/.test(form.sort_order.trim() || "0")) errors.sort_order = "Un nombre entier.";
  const milestone = validateMilestones(form.milestones);
  if (milestone) errors.milestones = milestone;
  return errors;
}

const messageOf = (failure: unknown, fallback: string) =>
  failure instanceof ApiError && failure.status === 401
    ? "Ta session a expiré : reconnecte-toi puis réessaie."
    : failure instanceof Error
      ? failure.message
      : fallback;

export function AdminTeamEditor() {
  const { id } = useParams();
  const isNew = id === undefined;
  const navigate = useNavigate();
  const { notify } = useToast();
  const loaded = useAsync(() => (id ? adminGetTeam(id) : Promise.resolve(null)), [id]);

  const [form, setForm] = useState<Form>(blank);
  const [saved, setSaved] = useState<TeamAdmin | null>(null);
  const [lang, setLang] = useState<"fr" | "en">("fr");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  useEffect(() => {
    if (loaded.data) {
      setForm(fromTeam(loaded.data));
      setSaved(loaded.data);
    }
  }, [loaded.data]);

  const update = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    if (errors[key]) setErrors((current) => Object.fromEntries(Object.entries(current).filter(([name]) => name !== key)));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found = validate(form);
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length > 0) {
      setFormError(found.milestones ?? "Certains champs sont à corriger.");
      return;
    }
    setSaving(true);
    try {
      const result = isNew ? await adminCreateTeam(toInput(form)) : await adminUpdateTeam(id, toInput(form));
      setSaved(result);
      setForm(fromTeam(result));
      notify(`Équipe enregistrée - ${result.is_visible ? "visible sur le site" : "masquée du site"}.`);
      if (isNew) navigate(`/admin/equipes/${result.id}`, { replace: true });
    } catch (failure) {
      if (failure instanceof ApiError && Object.keys(failure.fields).length > 0) setErrors(failure.fields);
      if (failure instanceof ApiError && failure.status === 409) setErrors({ slug: failure.message });
      setFormError(messageOf(failure, "L’enregistrement a échoué."));
    } finally {
      setSaving(false);
    }
  };

  if (!isNew && loaded.loading && !saved)
    return (
      <p role="status" className="py-16 text-center text-sm text-muted-foreground">
        Chargement…
      </p>
    );
  if (!isNew && loaded.error)
    return (
      <div role="alert" className="border border-border p-8 text-center">
        <p>
          {loaded.error instanceof ApiError && loaded.error.status === 404
            ? "Cette équipe n’existe pas."
            : "Impossible de charger l’équipe."}
        </p>
        <Button asChild variant="outline" className="mt-4">
          <Link to="/admin/equipes">Retour à la liste</Link>
        </Button>
      </div>
    );

  const describe = (key: string) => (errors[key] ? { "aria-invalid": true, "aria-describedby": `${key}-message` } : {});
  const taglineKey = lang === "fr" ? "tagline" : "tagline_en";
  const descriptionKey = lang === "fr" ? "description" : "description_en";

  return (
    <form onSubmit={submit} noValidate>
      <Button asChild variant="ghost" size="sm" className="-ml-3">
        <Link to="/admin/equipes">
          <ArrowLeft />
          Équipes
        </Link>
      </Button>

      <header className="mt-2 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="font-display text-4xl">{isNew ? "Nouvelle équipe" : "Modifier l’équipe"}</h1>
            {!isNew && !form.is_visible && <span className="status-chip">Masquée</span>}
          </div>
          <BrushUnderline className="mt-1 h-2 w-24 text-primary" />
        </div>
        <div className="flex items-center gap-2">
          {saved?.is_visible && (
            <Button asChild variant="outline">
              <Link to={`/equipes/${saved.slug}`} target="_blank" rel="noopener">
                Voir sur le site
                <ExternalLink />
              </Link>
            </Button>
          )}
          <Button type="submit" disabled={saving}>
            {saving ? "Enregistrement…" : "Enregistrer"}
          </Button>
        </div>
      </header>

      {formError && (
        <p role="alert" className="mt-6 border border-primary/60 bg-secondary p-3 text-sm">
          {formError}
        </p>
      )}

      <p className="mt-6 text-sm text-muted-foreground">
        Seuls les champs marqués d’une <span className="text-primary">*</span> sont obligatoires.
      </p>

      <div className="mt-6 flex gap-1 border-b border-border" role="group" aria-label="Langue du contenu">
        {(["fr", "en"] as const).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={lang === key}
            onClick={() => setLang(key)}
            className="-mb-px border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary aria-pressed:font-medium aria-pressed:text-foreground"
          >
            {key === "fr" ? "Français" : "English"}
          </button>
        ))}
      </div>

      <div className="mt-8 grid gap-8 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <Field id="name" label="Nom" required error={errors.name} counter={`${form.name.length}/${LIMITS.name}`}>
            <input
              id="name"
              value={form.name}
              maxLength={LIMITS.name}
              onChange={(e) => update("name", e.target.value)}
              className={cn(inputClass, "h-11 font-display text-xl")}
              {...describe("name")}
            />
          </Field>

          <div className="grid gap-6 sm:grid-cols-2">
            <Field id="game" label="Jeu" counter={`${form.game.length}/${LIMITS.game}`}>
              <input
                id="game"
                value={form.game}
                maxLength={LIMITS.game}
                onChange={(e) => update("game", e.target.value)}
                className={cn(inputClass, "h-10")}
              />
            </Field>
            <Field
              id="division"
              label="Division"
              hint="LFL2, Académie, Division 2…"
              tip="Texte libre, affiché en pastille sur la bannière de l’équipe. Laisse vide pour ne rien afficher."
            >
              <input
                id="division"
                value={form.division}
                maxLength={LIMITS.division}
                onChange={(e) => update("division", e.target.value)}
                className={cn(inputClass, "h-10")}
              />
            </Field>
          </div>

          <Field
            id={taglineKey}
            label={lang === "fr" ? "Devise" : "Devise (EN)"}
            hint={
              lang === "fr"
                ? "Une phrase courte, affichée sous le nom."
                : "Sans version anglaise, la devise française est affichée."
            }
            counter={`${form[taglineKey].length}/${LIMITS.tagline}`}
          >
            <input
              id={taglineKey}
              value={form[taglineKey]}
              maxLength={LIMITS.tagline}
              onChange={(e) => update(taglineKey, e.target.value)}
              className={cn(inputClass, "h-10 font-brush")}
            />
          </Field>

          <Field
            id={descriptionKey}
            label={lang === "fr" ? "Présentation" : "Présentation (EN)"}
            hint="D’où vient l’équipe, ce qu’elle vise."
            counter={`${form[descriptionKey].length}/${LIMITS.description}`}
          >
            <textarea
              id={descriptionKey}
              rows={4}
              value={form[descriptionKey]}
              maxLength={LIMITS.description}
              onChange={(e) => update(descriptionKey, e.target.value)}
              className={cn(inputClass, "py-2")}
            />
          </Field>

          <section aria-labelledby="milestones-title" className="border-t border-border pt-8">
            <h2 id="milestones-title" className="font-display text-2xl">
              Chronologie
            </h2>
            <div className="mt-3">
              <MilestoneEditor milestones={form.milestones} lang={lang} onChange={(milestones) => update("milestones", milestones)} />
            </div>
          </section>
        </div>

        <aside className="space-y-6">
          <ImageField
            id="logo_url"
            label="Logo"
            hint="Posé sur une plaque noire (prévoir un logo blanc à fond transparent)."
            value={form.logo_url}
            onChange={(value) => update("logo_url", value)}
            error={errors.logo_url}
            previewAlt={`Logo de ${form.name || "l’équipe"}`}
            previewClassName="aspect-square object-contain bg-[var(--color-team-logo-plate)] p-4"
            spec={IMAGE_SPECS.teamLogo}
          />

          <ImageField
            id="banner_url"
            label="Bandeau"
            hint="Illustration en trame derrière le titre (dessin plutôt que photo)."
            value={form.banner_url}
            onChange={(value) => update("banner_url", value)}
            error={errors.banner_url}
            previewAlt={`Bandeau de ${form.name || "l’équipe"}`}
            previewClassName="aspect-[4/1] object-cover"
            spec={IMAGE_SPECS.teamBanner}
          />

          <Field
            id="color"
            label="Couleur"
            hint="Liseré de l’équipe au classement et sur le podium."
            error={errors.color}
          >
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label="Choisir la couleur"
                value={/^#[0-9a-fA-F]{6}$/.test(form.color.trim()) ? form.color.trim() : "#8c1f28"}
                onChange={(e) => update("color", e.target.value)}
                className="h-10 w-12 shrink-0 border border-border bg-transparent p-1"
              />
              <input
                id="color"
                value={form.color}
                maxLength={7}
                placeholder="#8c1f28"
                onChange={(e) => update("color", e.target.value)}
                className={cn(inputClass, "h-10")}
                {...describe("color")}
              />
            </div>
          </Field>

          <Field id="founded_on" label="Date de création" hint="Seule l’année est affichée.">
            <input
              id="founded_on"
              type="date"
              value={form.founded_on}
              onChange={(e) => update("founded_on", e.target.value)}
              className={cn(inputClass, "h-10")}
            />
          </Field>

          <Field
            id="slug"
            label="Adresse (slug)"
            hint={isNew ? "Déduite du nom si elle est vide." : "Modifier l’adresse casse les liens déjà partagés."}
            tip={SLUG_TIP}
            error={errors.slug}
          >
            <input
              id="slug"
              value={form.slug}
              maxLength={80}
              placeholder="le-cercle-academie"
              onChange={(e) => update("slug", e.target.value)}
              className={cn(inputClass, "h-10")}
              {...describe("slug")}
            />
          </Field>

          <Field id="sort_order" label="Ordre d’affichage" hint="Le plus petit en premier sur le cercle." error={errors.sort_order}>
            <input
              id="sort_order"
              inputMode="numeric"
              value={form.sort_order}
              onChange={(e) => update("sort_order", e.target.value)}
              className={cn(inputClass, "h-10")}
              {...describe("sort_order")}
            />
          </Field>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.is_visible}
              onChange={(e) => update("is_visible", e.target.checked)}
              className="size-4 accent-[var(--primary)]"
            />
            Visible sur le site
          </label>

          {!isNew && (
            <Button type="button" variant="outline" className="w-full" onClick={() => setConfirmingDelete(true)}>
              <Trash2 />
              Supprimer l’équipe
            </Button>
          )}
        </aside>
      </div>

      <ConfirmDelete
        title={confirmingDelete ? form.name : null}
        question="Supprimer cette équipe ?"
        consequence="sera supprimée définitivement, avec sa chronologie. Ses joueurs sont conservés, sans équipe."
        onClose={() => setConfirmingDelete(false)}
        onConfirm={async () => {
          if (!id) return;
          await adminDeleteTeam(id);
          notify("Équipe supprimée.");
          navigate("/admin/equipes", { replace: true });
        }}
      />
    </form>
  );
}
