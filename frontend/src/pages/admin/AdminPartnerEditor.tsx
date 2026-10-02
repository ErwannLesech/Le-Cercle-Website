import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, ExternalLink, Trash2 } from "lucide-react";
import { ConfirmDelete } from "@/components/admin/ConfirmDelete";
import { Field, inputClass } from "@/components/admin/Field";
import { ImageField } from "@/components/admin/ImageField";
import { IMAGE_SPECS } from "@/lib/imageSpecs";
import { useToast } from "@/components/feedback/Toast";
import { BrushUnderline } from "@/components/ink/Ink";
import { PartnerItem } from "@/components/partners/PartnerCards";
import { TierMark } from "@/components/partners/PartnerRings";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/data/http";
import {
  adminCreatePartner,
  adminDeletePartner,
  adminGetPartner,
  adminUpdatePartner,
  PARTNER_TIERS,
  TIER_LABEL,
  type Partner,
  type PartnerAdmin,
  type PartnerInput,
  type PartnerTier,
} from "@/data/partners";
import { useAsync } from "@/hooks/useAsync";
import { isHttpUrl, isImageUrl } from "@/lib/validation";
import { cn } from "@/lib/utils";

type Form = {
  name: string;
  tier: PartnerTier;
  category: string;
  category_en: string;
  description: string;
  description_en: string;
  logo_url: string;
  url: string;
  since_year: string;
  sort_order: string;
  is_visible: boolean;
};

const LIMITS = { name: 120, category: 60, description: 500 };
const YEARS = { min: 1990, max: 2100 };

const TIER_HELP: Record<PartnerTier, string> = {
  title: "Mis en avant en grand, en tête de la page : le partenaire au centre du cercle.",
  official: "Fiche avec logo, présentation et lien.",
  supporter: "Pastille compacte : logo et nom.",
};

const blank = (): Form => ({
  name: "",
  tier: "official",
  category: "",
  category_en: "",
  description: "",
  description_en: "",
  logo_url: "",
  url: "",
  since_year: "",
  sort_order: "0",
  is_visible: true,
});

const fromPartner = (partner: PartnerAdmin): Form => ({
  name: partner.name,
  tier: partner.tier,
  category: partner.category ?? "",
  category_en: partner.category_en ?? "",
  description: partner.description ?? "",
  description_en: partner.description_en ?? "",
  logo_url: partner.logo_url ?? "",
  url: partner.url ?? "",
  since_year: partner.since_year === null ? "" : String(partner.since_year),
  sort_order: String(partner.sort_order),
  is_visible: partner.is_visible,
});

const orNull = (value: string) => value.trim() || null;

function toInput(form: Form): PartnerInput {
  return {
    name: form.name.trim(),
    tier: form.tier,
    category: orNull(form.category),
    category_en: orNull(form.category_en),
    description: orNull(form.description),
    description_en: orNull(form.description_en),
    logo_url: orNull(form.logo_url),
    url: orNull(form.url),
    since_year: form.since_year.trim() ? Number(form.since_year) : null,
    sort_order: Number(form.sort_order.trim() || "0"),
    is_visible: form.is_visible,
  };
}

/** Contrôles avant l'envoi ; le backend revalide tout (ces messages évitent juste un aller-retour). */
function validate(form: Form): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!form.name.trim()) errors.name = "Le nom est obligatoire.";
  if (form.url.trim() && !isHttpUrl(form.url)) errors.url = "Adresse invalide : elle doit commencer par https://";
  if (form.logo_url.trim() && !isImageUrl(form.logo_url))
    errors.logo_url = "Adresse invalide : elle doit commencer par https://";
  const year = form.since_year.trim();
  if (year && !(/^\d{4}$/.test(year) && Number(year) >= YEARS.min && Number(year) <= YEARS.max))
    errors.since_year = `Une année entre ${YEARS.min} et ${YEARS.max}.`;
  if (!/^-?\d+$/.test(form.sort_order.trim() || "0")) errors.sort_order = "Un nombre entier.";
  return errors;
}

/** Fiche telle que le site la montrera (champs invalides ignorés plutôt que cassés). */
function previewOf(form: Form): Partner {
  return {
    id: "preview",
    name: form.name.trim() || "Nom du partenaire",
    tier: form.tier,
    category: orNull(form.category),
    category_en: orNull(form.category_en),
    description: orNull(form.description),
    description_en: orNull(form.description_en),
    logo_url: isImageUrl(form.logo_url) ? form.logo_url.trim() : null,
    url: isHttpUrl(form.url) ? form.url.trim() : null,
    since_year: /^\d{4}$/.test(form.since_year.trim()) ? Number(form.since_year) : null,
  };
}

export function AdminPartnerEditor() {
  const { id } = useParams();
  const isNew = id === undefined;
  const navigate = useNavigate();
  const { notify } = useToast();
  const loaded = useAsync(() => (id ? adminGetPartner(id) : Promise.resolve(null)), [id]);

  const [form, setForm] = useState<Form>(blank);
  const [saved, setSaved] = useState<PartnerAdmin | null>(null); // dernière version enregistrée
  const [lang, setLang] = useState<"fr" | "en">("fr");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  useEffect(() => {
    if (loaded.data) {
      setForm(fromPartner(loaded.data));
      setSaved(loaded.data);
    }
  }, [loaded.data]);

  const update = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    if (errors[key])
      setErrors((current) => Object.fromEntries(Object.entries(current).filter(([name]) => name !== key)));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found = validate(form);
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length > 0) {
      setFormError("Certains champs sont à corriger.");
      return;
    }
    setSaving(true);
    try {
      const result = isNew ? await adminCreatePartner(toInput(form)) : await adminUpdatePartner(id, toInput(form));
      setSaved(result);
      setForm(fromPartner(result));
      notify(form.is_visible ? "Partenaire enregistré — visible sur le site." : "Partenaire enregistré — masqué du site.");
      if (isNew) navigate(`/admin/partenaires/${result.id}`, { replace: true });
    } catch (failure) {
      if (failure instanceof ApiError && Object.keys(failure.fields).length > 0) setErrors(failure.fields);
      setFormError(
        failure instanceof ApiError && failure.status === 401
          ? "Ta session a expiré : reconnecte-toi puis réessaie."
          : failure instanceof Error
            ? failure.message
            : "L’enregistrement a échoué.",
      );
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
        <p>{loaded.error instanceof ApiError && loaded.error.status === 404 ? "Ce partenaire n’existe pas." : "Impossible de charger le partenaire."}</p>
        <Button asChild variant="outline" className="mt-4">
          <Link to="/admin/partenaires">Retour à la liste</Link>
        </Button>
      </div>
    );

  const describe = (key: keyof Form) => (errors[key] ? { "aria-invalid": true, "aria-describedby": `${key}-message` } : {});
  const categoryKey = lang === "fr" ? "category" : "category_en";
  const descriptionKey = lang === "fr" ? "description" : "description_en";
  const previewWidth = { title: "", official: "max-w-sm", supporter: "max-w-[15rem]" }[form.tier];

  return (
    <form onSubmit={submit} noValidate>
      <Button asChild variant="ghost" size="sm" className="-ml-3">
        <Link to="/admin/partenaires">
          <ArrowLeft />
          Partenaires
        </Link>
      </Button>

      <header className="mt-2 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="font-display text-4xl">{isNew ? "Nouveau partenaire" : "Modifier le partenaire"}</h1>
            {!isNew && !form.is_visible && <span className="status-chip">Masqué</span>}
          </div>
          <BrushUnderline className="mt-1 h-2 w-24 text-primary" />
        </div>
        <div className="flex items-center gap-2">
          {saved?.is_visible && (
            <Button asChild variant="outline">
              <Link to="/partenaires" target="_blank" rel="noopener">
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

      <div className="mt-8 grid gap-8 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <Field id="name" label="Nom" error={errors.name} counter={`${form.name.length}/${LIMITS.name}`}>
            <input
              id="name"
              value={form.name}
              maxLength={LIMITS.name}
              onChange={(e) => update("name", e.target.value)}
              className={cn(inputClass, "h-11 font-display text-xl")}
              {...describe("name")}
            />
          </Field>

          <Field
            id="url"
            label="Site du partenaire"
            hint="Le lien du site de référence : toute la fiche y mène, dans un nouvel onglet. Sans adresse, la fiche n’est pas cliquable."
            error={errors.url}
          >
            <input
              id="url"
              type="url"
              inputMode="url"
              placeholder="https://…"
              value={form.url}
              onChange={(e) => update("url", e.target.value)}
              className={cn(inputClass, "h-10")}
              {...describe("url")}
            />
          </Field>

          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex h-8 rounded-md border border-border p-0.5" role="group" aria-label="Langue du contenu">
                {(["fr", "en"] as const).map((key) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={lang === key}
                    onClick={() => setLang(key)}
                    className="min-w-16 rounded-sm px-3 text-[11px] font-semibold text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-foreground aria-pressed:text-background"
                  >
                    {key === "fr" ? "Français" : "Anglais"}
                  </button>
                ))}
              </div>
              {lang === "en" && (
                <p className="text-xs text-muted-foreground">
                  Facultatif — affiché quand le site est en anglais ; le français s’affiche par défaut si vide.
                </p>
              )}
            </div>
            <Field
              id="category"
              label="Secteur"
              hint="Facultatif — « Périphériques », « Boissons »… s’affiche sous le nom."
              error={errors.category ?? errors.category_en}
              counter={`${form[categoryKey].length}/${LIMITS.category}`}
              className="mb-6"
            >
              <input
                id="category"
                value={form[categoryKey]}
                maxLength={LIMITS.category}
                onChange={(e) => update(categoryKey, e.target.value)}
                className={cn(inputClass, "h-10")}
                {...(errors.category || errors.category_en
                  ? { "aria-invalid": true, "aria-describedby": "category-message" }
                  : {})}
              />
            </Field>
            <Field
              id="description"
              label="Présentation"
              hint="Quelques phrases : ce que fait le partenaire et ce qui le lie au Cercle (facultatif). Non affichée pour les soutiens."
              error={errors.description ?? errors.description_en}
              counter={`${form[descriptionKey].length}/${LIMITS.description}`}
            >
              <textarea
                id="description"
                rows={5}
                value={form[descriptionKey]}
                maxLength={LIMITS.description}
                onChange={(e) => update(descriptionKey, e.target.value)}
                className={cn(inputClass, "py-2")}
                {...(errors.description || errors.description_en
                  ? { "aria-invalid": true, "aria-describedby": "description-message" }
                  : {})}
              />
            </Field>
          </div>

          <div>
            <h2 className="mb-1.5 text-xs font-semibold uppercase tracking-[.1em]">Aperçu sur le site</h2>
            <p className="mb-3 text-xs text-muted-foreground">
              Se met à jour au fil de la saisie ; la présentation dépend du niveau choisi.
            </p>
            <div className={previewWidth}>
              <PartnerItem partner={previewOf(form)} />
            </div>
          </div>
        </div>

        <aside className="space-y-6 xl:border-l xl:border-border xl:pl-8">
          <fieldset>
            <legend className="mb-1.5 text-xs font-semibold uppercase tracking-[.1em]">Niveau de partenariat</legend>
            <div className="grid gap-1.5">
              {PARTNER_TIERS.map((tier) => (
                <button
                  key={tier}
                  type="button"
                  aria-pressed={form.tier === tier}
                  onClick={() => update("tier", tier)}
                  className="flex items-center gap-3 border border-border px-3 py-2 text-left text-sm transition-colors hover:border-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary aria-pressed:bg-secondary"
                >
                  <TierMark tier={tier} />
                  <span className="font-medium">{TIER_LABEL[tier]}</span>
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">{TIER_HELP[form.tier]}</p>
          </fieldset>

          <fieldset className="space-y-3">
            <legend className="mb-1.5 text-xs font-semibold uppercase tracking-[.1em]">Affichage</legend>
            {([[true, "Visible", "Présent sur la page Partenaires et l’accueil."], [false, "Masqué", "Conservé ici, invisible du public."]] as const).map(([value, label, help]) => (
              <label key={label} className="flex cursor-pointer items-start gap-3 text-sm">
                <input
                  type="radio"
                  name="visibility"
                  checked={form.is_visible === value}
                  onChange={() => update("is_visible", value)}
                  className="mt-1 size-4 accent-primary"
                />
                <span>
                  <span className="font-medium">{label}</span>
                  <span className="block text-xs text-muted-foreground">{help}</span>
                </span>
              </label>
            ))}
          </fieldset>

          <ImageField
            id="logo_url"
            label="Logo"
            hint="Lien vers un logo (fond transparent conseillé), ou importe un fichier. Un SVG s’ajoute par lien"
            value={form.logo_url}
            onChange={(value) => update("logo_url", value)}
            error={errors.logo_url}
            previewAlt="Aperçu du logo"
            previewClassName="partner-plate aspect-[3/2] object-contain p-4"
            spec={IMAGE_SPECS.partnerLogo}
          />

          <Field
            id="since_year"
            label="Partenaire depuis"
            hint="Année de début du partenariat (facultatif)."
            error={errors.since_year}
          >
            <input
              id="since_year"
              inputMode="numeric"
              placeholder="2025"
              value={form.since_year}
              onChange={(e) => update("since_year", e.target.value)}
              className={cn(inputClass, "h-10")}
              {...describe("since_year")}
            />
          </Field>

          <Field
            id="sort_order"
            label="Ordre"
            hint="Dans un même niveau, le plus petit nombre passe en premier (puis l’ordre alphabétique)."
            error={errors.sort_order}
          >
            <input
              id="sort_order"
              inputMode="numeric"
              value={form.sort_order}
              onChange={(e) => update("sort_order", e.target.value)}
              className={cn(inputClass, "h-10")}
              {...describe("sort_order")}
            />
          </Field>

          {!isNew && (
            <Button type="button" variant="outline" className="w-full" onClick={() => setConfirmingDelete(true)}>
              <Trash2 />
              Supprimer le partenaire
            </Button>
          )}
        </aside>
      </div>

      <ConfirmDelete
        title={confirmingDelete ? form.name : null}
        question="Supprimer ce partenaire ?"
        consequence="sera supprimé définitivement, sans possibilité de le récupérer. Pour le retirer seulement du site, masque-le."
        onClose={() => setConfirmingDelete(false)}
        onConfirm={async () => {
          if (!id) return;
          await adminDeletePartner(id);
          notify("Partenaire supprimé.");
          navigate("/admin/partenaires", { replace: true });
        }}
      />
    </form>
  );
}
