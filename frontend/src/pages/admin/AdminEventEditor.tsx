import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowDown, ArrowLeft, ArrowUp, ExternalLink, Plus, Trash2, Wand2 } from "lucide-react";
import { ConfirmDelete } from "@/components/admin/ConfirmDelete";
import { Field, SLUG_TIP, inputClass } from "@/components/admin/Field";
import { ImageField } from "@/components/admin/ImageField";
import { IMAGE_SPECS } from "@/lib/imageSpecs";
import { DocumentField } from "@/components/admin/DocumentField";
import { EventTeams, type ParticipantForm } from "@/components/admin/EventTeams";
import { StageEditor, type StageForm } from "@/components/admin/StageEditor";
import { EventNCard } from "@/components/events/EventCards";
import { useToast } from "@/components/feedback/Toast";
import { BrushUnderline } from "@/components/ink/Ink";
import { Button } from "@/components/ui/button";
import {
  adminCreateEvent,
  adminDeleteEvent,
  adminGetEvent,
  adminUpdateEvent,
  computePhase,
  EVENT_TYPES,
  REGISTRATION_LABEL,
  REGISTRATION_STATUSES,
  TYPE_LABEL,
  isTableFormat,
  isUndecidedForfeit,
  type EventAdmin,
  type EventInput,
  type EventSummary,
  type EventType,
  type RegistrationStatus,
} from "@/data/events";
import { ApiError } from "@/data/http";
import { useAsync } from "@/hooks/useAsync";
import { toLocalInput } from "@/lib/format";
import { manualRowsFromStandings, standingsFromManualRows } from "@/components/admin/ManualStandings";
import { placementsFromBracket } from "@/lib/placements";
import { isHttpUrl, isImageUrl } from "@/lib/validation";
import { cn } from "@/lib/utils";

type ResultForm = { place: string; place_to: string; name: string; detail: string };
type ImageForm = { url: string; caption: string };
type Form = {
  title: string;
  title_en: string;
  type: EventType;
  summary: string;
  summary_en: string;
  body: string;
  body_en: string;
  game: string;
  location: string;
  prize: string;
  prize_en: string;
  cover_url: string;
  starts_at: string; // valeur d'un <input type="datetime-local">
  ends_at: string;
  is_cancelled: boolean;
  registration_status: RegistrationStatus | "";
  registration_url: string;
  stream_url: string;
  bracket_url: string;
  rules: string;
  rules_en: string;
  rules_url: string;
  rules_file_url: string;
  is_featured: boolean;
  is_published: boolean;
  slug: string;
  stages: StageForm[];
  results: ResultForm[];
  images: ImageForm[];
  participants: ParticipantForm[];
};
type Tab = "infos" | "rules" | "bracket" | "results" | "images";

const LIMITS = { title: 200, summary: 400, game: 60, location: 120, prize: 200, body: 50_000, rules: 50_000 };
const MAX_STAGES = 6;

const TAB_LABEL: Record<Tab, string> = {
  infos: "Informations",
  rules: "Règlement",
  bracket: "Bracket, poules & planning",
  results: "Résultats",
  images: "Visuels",
};

const blank = (): Form => ({
  title: "",
  title_en: "",
  type: "tournament",
  summary: "",
  summary_en: "",
  body: "",
  body_en: "",
  game: "",
  location: "",
  prize: "",
  prize_en: "",
  cover_url: "",
  starts_at: toLocalInput(new Date(Date.now() + 7 * 86_400_000)),
  ends_at: "",
  is_cancelled: false,
  registration_status: "",
  registration_url: "",
  stream_url: "",
  bracket_url: "",
  rules: "",
  rules_en: "",
  rules_url: "",
  rules_file_url: "",
  is_featured: false,
  is_published: false,
  slug: "",
  stages: [],
  results: [],
  images: [],
  participants: [],
});

const fromEvent = (event: EventAdmin): Form => ({
  title: event.title,
  title_en: event.title_en ?? "",
  type: event.type,
  summary: event.summary ?? "",
  summary_en: event.summary_en ?? "",
  body: event.body,
  body_en: event.body_en ?? "",
  game: event.game ?? "",
  location: event.location ?? "",
  prize: event.prize ?? "",
  prize_en: event.prize_en ?? "",
  cover_url: event.cover_url ?? "",
  starts_at: toLocalInput(event.starts_at),
  ends_at: event.ends_at ? toLocalInput(event.ends_at) : "",
  is_cancelled: event.is_cancelled,
  registration_status: event.registration_status ?? "",
  registration_url: event.registration_url ?? "",
  stream_url: event.stream_url ?? "",
  bracket_url: event.bracket_url ?? "",
  rules: event.rules ?? "",
  rules_en: event.rules_en ?? "",
  rules_url: event.rules_url ?? "",
  rules_file_url: event.rules_file_url ?? "",
  is_featured: event.is_featured,
  is_published: event.published_at !== null,
  slug: event.slug,
  stages: event.stages.map((stage) => ({
    name: stage.name,
    name_en: stage.name_en ?? "",
    format: stage.format,
    matches: stage.matches,
    standings: manualRowsFromStandings(stage.manual_standings),
    points: stage.manual_points.map((p) => ({ group_name: p.group_name, name: p.name, points: String(p.points) })),
    counts_toward: stage.counts_toward,
  })),
  results: event.results.map((r) => ({
    place: String(r.place),
    place_to: r.place_to === null ? "" : String(r.place_to),
    name: r.name,
    detail: r.detail ?? "",
  })),
  images: event.images.map((i) => ({ url: i.url, caption: i.caption ?? "" })),
  participants: event.participants.map((p) => ({ name: p.name, logo_url: p.logo_url ?? "" })),
});

const orNull = (value: string) => value.trim() || null;
const toIso = (local: string) => new Date(local).toISOString();

function toInput(form: Form): EventInput {
  return {
    title: form.title.trim(),
    title_en: orNull(form.title_en),
    type: form.type,
    summary: orNull(form.summary),
    summary_en: orNull(form.summary_en),
    body: form.body,
    body_en: orNull(form.body_en),
    game: orNull(form.game),
    location: orNull(form.location),
    prize: orNull(form.prize),
    prize_en: orNull(form.prize_en),
    cover_url: orNull(form.cover_url),
    starts_at: toIso(form.starts_at),
    ends_at: form.ends_at.trim() ? toIso(form.ends_at) : null,
    is_cancelled: form.is_cancelled,
    registration_status: form.registration_status || null,
    registration_url: orNull(form.registration_url),
    stream_url: orNull(form.stream_url),
    bracket_url: orNull(form.bracket_url),
    rules: orNull(form.rules),
    rules_en: orNull(form.rules_en),
    rules_url: orNull(form.rules_url),
    rules_file_url: orNull(form.rules_file_url),
    is_featured: form.is_featured,
    is_published: form.is_published,
    slug: orNull(form.slug),
    stages: form.stages.map((s) => ({ name: s.name.trim(), name_en: orNull(s.name_en), format: s.format, matches: s.matches, manual_standings: standingsFromManualRows(s.format, s.standings),
      manual_points: s.points
        .filter((p) => p.points.trim() !== "" && Number.isFinite(Number(p.points)))
        .map((p) => ({ group_name: p.group_name, name: p.name, points: Math.round(Number(p.points)) })),
      counts_toward: linkTarget(form.stages, s, form.stages.indexOf(s)),
    })),
    results: form.results.map((r) => ({
      place: Number(r.place),
      place_to: r.place_to.trim() ? Number(r.place_to) : null,
      name: r.name.trim(),
      detail: orNull(r.detail),
    })),
    images: form.images.map((i) => ({ url: i.url.trim(), caption: orNull(i.caption) })),
    // Les lignes sans nom sont ignorées ; sans logo, une équipe retombe sur celui du Cercle ou sur ses initiales.
    participants: form.participants
      .filter((p) => p.name.trim())
      .map((p) => ({ name: p.name.trim(), logo_url: orNull(p.logo_url) })),
  };
}

const validDate = (value: string) => value.trim() !== "" && !Number.isNaN(new Date(value).getTime());

/** Contrôles avant l'envoi ; le backend revalide tout (ces messages évitent juste un aller-retour). */
function validate(form: Form): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!form.title.trim()) errors.title = "Le titre est obligatoire.";
  if (!validDate(form.starts_at)) errors.starts_at = "Une date de début est obligatoire.";
  if (form.ends_at.trim()) {
    if (!validDate(form.ends_at)) errors.ends_at = "Date de fin invalide.";
    else if (validDate(form.starts_at) && new Date(form.ends_at) < new Date(form.starts_at))
      errors.ends_at = "La fin ne peut pas précéder le début.";
  }
  for (const key of ["registration_url", "stream_url", "bracket_url", "rules_url"] as const)
    if (form[key].trim() && !isHttpUrl(form[key])) errors[key] = "Adresse invalide : elle doit commencer par https://";
  if (form.cover_url.trim() && !isImageUrl(form.cover_url)) errors.cover_url = "Adresse invalide : elle doit commencer par https://";
  if (form.slug.trim() && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(form.slug.trim()))
    errors.slug = "Lettres minuscules, chiffres et tirets uniquement.";
  if (form.stages.some((s) => !s.name.trim())) errors.stages = "Chaque phase doit avoir un nom.";
  else if (form.stages.some((s) => s.matches.some(isUndecidedForfeit)))
    errors.stages = "Un match en forfait doit désigner son vainqueur (trophée) ou avoir un score.";
  if (form.participants.some((p) => p.logo_url.trim() && !isImageUrl(p.logo_url)))
    errors.participants = "Chaque logo demande une adresse https:// ou un fichier importé.";
  else {
    const names = form.participants.map((p) => p.name.trim().toLowerCase()).filter(Boolean);
    if (new Set(names).size !== names.length) errors.participants = "Une équipe figure deux fois dans la liste des équipes inscrites.";
  }
  if (form.results.some((r) => !r.name.trim() || !/^\d+$/.test(r.place.trim()) || Number(r.place) < 1))
    errors.results = "Chaque ligne du classement demande une place (1, 2, 3…) et un nom.";
  else if (form.results.some((r) => r.place_to.trim() && (!/^\d+$/.test(r.place_to.trim()) || Number(r.place_to) < Number(r.place))))
    errors.results = "Pour une plage de places (5 à 8), la fin doit être supérieure ou égale au début.";
  if (form.images.some((i) => !isImageUrl(i.url))) errors.images = "Chaque visuel demande une adresse https:// ou un fichier importé.";
  return errors;
}

/** Où l'erreur se lit : onglet à ouvrir quand l'enregistrement échoue. */
const TAB_OF_ERROR: Record<string, Tab> = {
  rules_url: "rules",
  rules: "rules",
  rules_en: "rules",
  stages: "bracket",
  participants: "bracket",
  results: "results",
  images: "images",
};

/** Carte telle que le site la montrera (champs invalides ignorés plutôt que cassés). */
function previewOf(form: Form): EventSummary {
  const start = validDate(form.starts_at) ? new Date(form.starts_at) : new Date();
  const end = validDate(form.ends_at) ? new Date(form.ends_at) : null;
  return {
    id: "preview",
    slug: "apercu",
    type: form.type,
    title: form.title.trim() || "Titre de l’événement",
    title_en: orNull(form.title_en),
    summary: orNull(form.summary),
    summary_en: orNull(form.summary_en),
    game: orNull(form.game),
    location: orNull(form.location),
    cover_url: isImageUrl(form.cover_url) ? form.cover_url.trim() : null,
    starts_at: start.toISOString(),
    ends_at: end ? end.toISOString() : null,
    is_cancelled: form.is_cancelled,
    phase: computePhase(start, end),
    registration_status: form.registration_status || null,
    stream_url: null,
    has_bracket: form.stages.some((s) => s.matches.length > 0),
    has_results: form.results.length > 0 || form.images.length > 0,
    is_featured: form.is_featured,
    next_matches: [],
  };
}

/** Bascule entre le texte français (obligatoire) et sa version anglaise (facultative). */
function LangSwitch({ lang, onChange }: { lang: "fr" | "en"; onChange: (lang: "fr" | "en") => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex h-8 rounded-md border border-border p-0.5" role="group" aria-label="Langue du contenu">
        {(["fr", "en"] as const).map((code) => (
          <button
            key={code}
            type="button"
            aria-pressed={lang === code}
            onClick={() => onChange(code)}
            className="min-w-16 rounded-sm px-3 text-[11px] font-semibold text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-foreground aria-pressed:text-background"
          >
            {code === "fr" ? "Français" : "Anglais"}
          </button>
        ))}
      </div>
      {lang === "en" && (
        <p className="text-xs text-muted-foreground">Facultatif : sans version anglaise, le texte français est affiché.</p>
      )}
    </div>
  );
}

const move = <T,>(list: T[], index: number, direction: -1 | 1): T[] => {
  const target = index + direction;
  if (target < 0 || target >= list.length) return list;
  const copy = [...list];
  [copy[index], copy[target]] = [copy[target], copy[index]];
  return copy;
};

/** Championnat que la phase (format libre) alimente, s'il est toujours un championnat placé avant elle ; null sinon. */
function linkTarget(stages: StageForm[], stage: StageForm, index: number): number | null {
  const target = stage.counts_toward;
  if (stage.format !== "free" || target === null || target >= index) return null;
  return stages[target]?.format === "league" ? target : null;
}

/**
 * Phases réordonnées (`order` : anciennes positions, dans le nouvel ordre ; une phase absente est supprimée) : un
 * format libre suit son championnat à sa nouvelle place, et perd le lien si ce championnat n'est plus avant lui.
 */
function reorderStages(stages: StageForm[], order: number[]): StageForm[] {
  const next = order.map((old) => {
    const stage = stages[old];
    const target = stage.counts_toward === null ? -1 : order.indexOf(stage.counts_toward);
    return { ...stage, counts_toward: target === -1 ? null : target };
  });
  return next.map((stage, index) => ({ ...stage, counts_toward: linkTarget(next, stage, index) }));
}

export function AdminEventEditor() {
  const { id } = useParams();
  const isNew = id === undefined;
  const navigate = useNavigate();
  const { notify } = useToast();
  const loaded = useAsync(() => (id ? adminGetEvent(id) : Promise.resolve(null)), [id]);

  const [form, setForm] = useState<Form>(blank);
  const [saved, setSaved] = useState<EventAdmin | null>(null); // dernière version enregistrée
  const [tab, setTab] = useState<Tab>("infos");
  const [lang, setLang] = useState<"fr" | "en">("fr");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [resultsHint, setResultsHint] = useState<string | null>(null);
  // Contenu du formulaire à la dernière ouverture / sauvegarde : sert à savoir s'il y a des modifications en attente.
  const [baseline, setBaseline] = useState<string | null>(null);

  useEffect(() => {
    if (loaded.data) {
      const fresh = fromEvent(loaded.data);
      setForm(fresh);
      setSaved(loaded.data);
      setBaseline(JSON.stringify(fresh));
    }
  }, [loaded.data]);
  useEffect(() => {
    if (isNew) setBaseline(JSON.stringify(blank()));
    // Un nouvel événement part du formulaire vide : c'est sa référence tant qu'on n'a rien saisi.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const dirty = baseline !== null && JSON.stringify(form) !== baseline;

  const clearError = (key: string) =>
    errors[key] && setErrors((current) => Object.fromEntries(Object.entries(current).filter(([name]) => name !== key)));
  const update = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    clearError(key);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found = validate(form);
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length > 0) {
      const firstTab = Object.keys(found).map((key) => TAB_OF_ERROR[key] ?? "infos")[0];
      setTab(firstTab);
      setFormError("Certains champs sont à corriger.");
      return;
    }
    setSaving(true);
    try {
      const result = isNew ? await adminCreateEvent(toInput(form)) : await adminUpdateEvent(id, toInput(form));
      const fresh = fromEvent(result); // le serveur renvoie le bracket recalculé (vainqueurs avancés, classements)
      setSaved(result);
      setForm(fresh);
      setBaseline(JSON.stringify(fresh));
      notify(result.published_at ? "Événement enregistré - visible sur le site." : "Événement enregistré - brouillon (invisible du public).");
      if (isNew) navigate(`/admin/evenements/${result.id}`, { replace: true });
    } catch (failure) {
      if (failure instanceof ApiError && Object.keys(failure.fields).length > 0) {
        setErrors(failure.fields);
        setTab(TAB_OF_ERROR[Object.keys(failure.fields)[0]] ?? "infos");
      }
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
        <p>{loaded.error instanceof ApiError && loaded.error.status === 404 ? "Cet événement n’existe pas." : "Impossible de charger l’événement."}</p>
        <Button asChild variant="outline" className="mt-4">
          <Link to="/admin/evenements">Retour à la liste</Link>
        </Button>
      </div>
    );

  // Dernière phase à élimination : c'est elle qui donne le classement final.
  const placementSource = [...form.stages]
    .reverse()
    .find((stage) => !isTableFormat(stage.format) && stage.format !== "free" && stage.matches.length > 0);
  const prefillResults = () => {
    if (!placementSource) return;
    const placements = placementsFromBracket(placementSource.format, placementSource.matches);
    if (placements === null) {
      setResultsHint("La finale n’est pas encore jouée : renseigne ses scores dans « Bracket & poules », puis reviens ici.");
      return;
    }
    if (form.results.length > 0 && !window.confirm("Remplacer le classement actuel par celui du bracket ?")) return;
    setResultsHint(null);
    setForm((c) => ({
      ...c,
      results: placements.map((p) => ({ place: String(p.place), place_to: p.place_to === null ? "" : String(p.place_to), name: p.name, detail: "" })),
    }));
    clearError("results");
  };

  const describe = (key: string) => (errors[key] ? { "aria-invalid": true, "aria-describedby": `${key}-message` } : {});
  const suffix = lang === "fr" ? "" : "_en";
  const localized = <B extends "title" | "summary" | "body" | "prize">(base: B) => `${base}${suffix}` as `${B}` | `${B}_en`;
  const counts: Record<Tab, number | null> = {
    infos: null,
    rules: null,
    bracket: form.stages.length,
    results: form.results.length,
    images: form.images.length,
  };

  return (
    <form onSubmit={submit} noValidate className={cn(dirty && "pb-24")}>
      <Button asChild variant="ghost" size="sm" className="-ml-3">
        <Link to="/admin/evenements">
          <ArrowLeft />
          Événements
        </Link>
      </Button>

      <header className="mt-2 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="font-display text-4xl">{isNew ? "Nouvel événement" : "Modifier l’événement"}</h1>
            {!isNew && <span className={cn("status-chip", form.is_published && "status-open")}>{form.is_published ? "Publié" : "Brouillon"}</span>}
          </div>
          <BrushUnderline className="mt-1 h-2 w-24 text-primary" />
        </div>
        <div className="flex items-center gap-2">
          {saved?.published_at && (
            <Button asChild variant="outline">
              <Link to={`/events/${saved.slug}`} target="_blank" rel="noopener">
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

      <div className="mt-8 flex flex-wrap gap-1 border-b border-border" role="tablist" aria-label="Sections de l’événement">
        {(Object.keys(TAB_LABEL) as Tab[]).map((name) => {
          const count = counts[name];
          return (
          <button
            key={name}
            type="button"
            role="tab"
            id={`tab-${name}`}
            aria-selected={tab === name}
            aria-controls={`panel-${name}`}
            onClick={() => setTab(name)}
            className="-mb-px border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-selected:border-primary aria-selected:font-medium aria-selected:text-foreground"
          >
            {TAB_LABEL[name]}
            {count !== null && count > 0 && <span className="ml-1.5 tabular-nums text-xs">({count})</span>}
            {TAB_OF_ERROR[Object.keys(errors)[0] ?? ""] === name && <span className="ml-1.5 text-primary" aria-label="à corriger">●</span>}
          </button>
          );
        })}
      </div>

      {tab === "infos" && (
        <div role="tabpanel" id="panel-infos" aria-labelledby="tab-infos" className="mt-8 grid gap-8 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="space-y-6">
            <LangSwitch lang={lang} onChange={setLang} />

            <Field id="title" label="Titre" error={errors.title} counter={`${form[localized("title")].length}/${LIMITS.title}`}>
              <input
                id="title"
                value={form[localized("title")]}
                maxLength={LIMITS.title}
                onChange={(e) => update(localized("title"), e.target.value)}
                className={cn(inputClass, "h-11 font-display text-xl")}
                {...describe("title")}
              />
            </Field>

            <Field
              id="summary"
              label="Résumé"
              hint="Une ou deux phrases, affichées sur les cartes et en tête de la page (facultatif)."
              counter={`${form[localized("summary")].length}/${LIMITS.summary}`}
            >
              <textarea
                id="summary"
                rows={3}
                value={form[localized("summary")]}
                maxLength={LIMITS.summary}
                onChange={(e) => update(localized("summary"), e.target.value)}
                className={cn(inputClass, "py-2")}
              />
            </Field>

            <div className="grid gap-6 sm:grid-cols-2">
              <Field id="starts_at" label="Début" error={errors.starts_at}>
                <input
                  id="starts_at"
                  type="datetime-local"
                  value={form.starts_at}
                  onChange={(e) => update("starts_at", e.target.value)}
                  className={cn(inputClass, "h-10")}
                  {...describe("starts_at")}
                />
              </Field>
              <Field
                id="ends_at"
                label="Fin"
                hint="Facultatif."
                tip="Sans date de fin, l’événement est « en cours » pendant 3 h après son début. Indique une fin pour un tournoi sur plusieurs jours."
                error={errors.ends_at}
              >
                <input
                  id="ends_at"
                  type="datetime-local"
                  value={form.ends_at}
                  onChange={(e) => update("ends_at", e.target.value)}
                  className={cn(inputClass, "h-10")}
                  {...describe("ends_at")}
                />
              </Field>
            </div>

            <div className="grid gap-6 sm:grid-cols-2">
              <Field id="game" label="Jeu" hint="Facultatif." counter={`${form.game.length}/${LIMITS.game}`}>
                <input
                  id="game"
                  value={form.game}
                  maxLength={LIMITS.game}
                  placeholder="League of Legends"
                  onChange={(e) => update("game", e.target.value)}
                  className={cn(inputClass, "h-10")}
                />
              </Field>
              <Field id="location" label="Lieu" hint="Facultatif : « En ligne », une ville…" counter={`${form.location.length}/${LIMITS.location}`}>
                <input
                  id="location"
                  value={form.location}
                  maxLength={LIMITS.location}
                  onChange={(e) => update("location", e.target.value)}
                  className={cn(inputClass, "h-10")}
                />
              </Field>
            </div>

            <Field id="prize" label="Dotation" hint="Facultatif : cashprize, lots…" counter={`${form[localized("prize")].length}/${LIMITS.prize}`}>
              <input
                id="prize"
                value={form[localized("prize")]}
                maxLength={LIMITS.prize}
                onChange={(e) => update(localized("prize"), e.target.value)}
                className={cn(inputClass, "h-10")}
              />
            </Field>

            <Field
              id="body"
              label="Présentation"
              hint="Format, déroulé, ambiance… Le règlement a son propre onglet."
              tip="Raccourcis : ## titre, **gras**, *italique*, - liste, [lien](https://…). Une ligne vide sépare deux paragraphes."
              counter={`${form[localized("body")].length}/${LIMITS.body}`}
            >
              <textarea
                id="body"
                rows={12}
                value={form[localized("body")]}
                maxLength={LIMITS.body}
                onChange={(e) => update(localized("body"), e.target.value)}
                className={cn(inputClass, "py-2 font-mono")}
              />
            </Field>

            <fieldset className="space-y-6 border-t border-border pt-6">
              <legend className="text-xs font-semibold uppercase tracking-[.1em]">Liens</legend>
              <div className="grid gap-6 sm:grid-cols-[200px_minmax(0,1fr)]">
                <Field id="registration_status" label="Inscriptions">
                  <select
                    id="registration_status"
                    value={form.registration_status}
                    onChange={(e) => update("registration_status", e.target.value as RegistrationStatus | "")}
                    className={cn(inputClass, "h-10")}
                  >
                    <option value="">Sans inscription</option>
                    {REGISTRATION_STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {REGISTRATION_LABEL[status]}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field
                  id="registration_url"
                  label="Lien d’inscription"
                  hint="Bouton « S’inscrire » de la page, affiché quand les inscriptions sont ouvertes (Discord, formulaire, Hexcore…)."
                  error={errors.registration_url}
                >
                  <input
                    id="registration_url"
                    type="url"
                    inputMode="url"
                    placeholder="https://…"
                    disabled={!form.registration_status}
                    value={form.registration_url}
                    onChange={(e) => update("registration_url", e.target.value)}
                    className={cn(inputClass, "h-10")}
                    {...describe("registration_url")}
                  />
                </Field>
              </div>
              <Field id="stream_url" label="Stream" hint="Lien Twitch ou YouTube du live (ou du replay une fois terminé)." error={errors.stream_url}>
                <input
                  id="stream_url"
                  type="url"
                  inputMode="url"
                  placeholder="https://twitch.tv/…"
                  value={form.stream_url}
                  onChange={(e) => update("stream_url", e.target.value)}
                  className={cn(inputClass, "h-10")}
                  {...describe("stream_url")}
                />
              </Field>
              <Field
                id="bracket_url"
                label="Bracket externe"
                hint="Lien vers le bracket hébergé ailleurs (Hexcore, Challonge, start.gg…), en complément ou à la place de celui saisi ici."
                error={errors.bracket_url}
              >
                <input
                  id="bracket_url"
                  type="url"
                  inputMode="url"
                  placeholder="https://…"
                  value={form.bracket_url}
                  onChange={(e) => update("bracket_url", e.target.value)}
                  className={cn(inputClass, "h-10")}
                  {...describe("bracket_url")}
                />
              </Field>
            </fieldset>

            <div>
              <h2 className="mb-1.5 text-xs font-semibold uppercase tracking-[.1em]">Aperçu sur le site</h2>
              <p className="mb-3 text-xs text-muted-foreground">Se met à jour au fil de la saisie.</p>
              <div className="max-w-sm">
                <EventNCard event={previewOf(form)} />
              </div>
            </div>
          </div>

          <aside className="space-y-6 xl:border-l xl:border-border xl:pl-8">
            <fieldset className="space-y-3">
              <legend className="mb-1.5 text-xs font-semibold uppercase tracking-[.1em]">Publication</legend>
              {([[true, "Publié", "Visible sur la page Events et l’accueil, selon ses dates."], [false, "Brouillon", "Invisible du public, en préparation."]] as const).map(([value, label, help]) => (
                <label key={label} className="flex cursor-pointer items-start gap-3 text-sm">
                  <input
                    type="radio"
                    name="publication"
                    checked={form.is_published === value}
                    onChange={() => update("is_published", value)}
                    className="mt-1 size-4 accent-primary"
                  />
                  <span>
                    <span className="font-medium">{label}</span>
                    <span className="block text-xs text-muted-foreground">{help}</span>
                  </span>
                </label>
              ))}
              <p className="text-xs text-muted-foreground">
                Le statut « à venir / en cours / terminé » se déduit tout seul des dates : rien à changer à la main.
              </p>
            </fieldset>

            <fieldset>
              <legend className="mb-1.5 text-xs font-semibold uppercase tracking-[.1em]">Type</legend>
              <div className="grid gap-1.5">
                {EVENT_TYPES.map((type) => (
                  <button
                    key={type}
                    type="button"
                    aria-pressed={form.type === type}
                    onClick={() => update("type", type)}
                    className="border border-border px-3 py-2 text-left text-sm font-medium transition-colors hover:border-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary aria-pressed:bg-secondary"
                  >
                    {TYPE_LABEL[type]}
                  </button>
                ))}
              </div>
            </fieldset>

            <label className="flex cursor-pointer items-start gap-3 text-sm">
              <input
                type="checkbox"
                checked={form.is_cancelled}
                onChange={(e) => update("is_cancelled", e.target.checked)}
                className="mt-1 size-4 accent-primary"
              />
              <span>
                <span className="font-medium">Événement annulé</span>
                <span className="block text-xs text-muted-foreground">
                  Reste visible, marqué « Annulé », et n’est plus mis en avant à l’accueil.
                </span>
              </span>
            </label>

            <label className="flex cursor-pointer items-start gap-3 text-sm">
              <input
                type="checkbox"
                checked={form.is_featured}
                onChange={(e) => update("is_featured", e.target.checked)}
                className="mt-1 size-4 accent-primary"
              />
              <span>
                <span className="font-medium">Mettre en avant en premier</span>
                <span className="block text-xs text-muted-foreground">
                  Passe devant les autres événements sur l’accueil et sur le bandeau de la page Events, même s’il n’a pas encore
                  commencé. La coche s’enlève toute seule quand l’événement est terminé (ou annulé).
                </span>
              </span>
            </label>

            <ImageField
              id="cover_url"
              label="Image de couverture"
              hint="Lien vers une image, ou importe un fichier. À défaut, un fond aux couleurs du Cercle s’affiche."
              value={form.cover_url}
              onChange={(value) => update("cover_url", value)}
              error={errors.cover_url}
              previewAlt="Aperçu de la couverture"
              spec={IMAGE_SPECS.eventCover}
            />

            <Field
              id="slug"
              label="Adresse"
              hint={isNew ? "Facultatif : générée depuis le titre. Ne change plus ensuite." : "Fixée à la création : /events/" + form.slug}
              tip={SLUG_TIP}
              error={errors.slug}
            >
              <input
                id="slug"
                value={form.slug}
                readOnly={!isNew}
                placeholder="cercle-open-2026"
                onChange={(e) => update("slug", e.target.value)}
                className={cn(inputClass, "h-10", !isNew && "text-muted-foreground")}
                {...describe("slug")}
              />
            </Field>

            {!isNew && (
              <Button type="button" variant="outline" className="w-full" onClick={() => setConfirmingDelete(true)}>
                <Trash2 />
                Supprimer l’événement
              </Button>
            )}
          </aside>
        </div>
      )}

      {tab === "rules" && (
        <div role="tabpanel" id="panel-rules" aria-labelledby="tab-rules" className="mt-8 max-w-3xl space-y-6">
          <p className="text-sm text-muted-foreground">
            L’onglet « Règlement » de la page de l’événement apparaît dès que le texte, le lien ou le PDF ci-dessous est
            renseigné. Ils se combinent : le texte s’affiche sur le site, le PDF devient un bouton de téléchargement et le lien
            un bouton vers un document hébergé ailleurs.
          </p>
          <LangSwitch lang={lang} onChange={setLang} />
          <Field
            id="rules"
            label="Texte du règlement"
            hint="Facultatif si tu renseignes un lien ou un PDF."
            tip="Raccourcis : ## titre, **gras**, *italique*, - liste, [lien](https://…). Une ligne vide sépare deux paragraphes."
            counter={`${form[lang === "fr" ? "rules" : "rules_en"].length}/${LIMITS.rules}`}
            error={errors.rules}
          >
            <textarea
              id="rules"
              rows={18}
              value={form[lang === "fr" ? "rules" : "rules_en"]}
              maxLength={LIMITS.rules}
              onChange={(e) => update(lang === "fr" ? "rules" : "rules_en", e.target.value)}
              className={cn(inputClass, "py-2 font-mono")}
            />
          </Field>
          <Field
            id="rules_url"
            label="Lien vers le règlement complet"
            hint="Google Doc, page Notion… Bouton « Lire le règlement complet » sur le site. Facultatif."
            error={errors.rules_url}
          >
            <input
              id="rules_url"
              type="url"
              inputMode="url"
              placeholder="https://docs.google.com/…"
              value={form.rules_url}
              onChange={(e) => update("rules_url", e.target.value)}
              className={cn(inputClass, "h-10")}
              {...describe("rules_url")}
            />
          </Field>
          <DocumentField
            id="rules_file_url"
            label="Document à télécharger"
            hint="Le règlement en PDF, importé sur le site : bouton « Télécharger le règlement » sur la page."
            value={form.rules_file_url}
            onChange={(value) => update("rules_file_url", value)}
          />
        </div>
      )}

      {tab === "bracket" && (
        <div role="tabpanel" id="panel-bracket" aria-labelledby="tab-bracket" className="mt-8 space-y-6">
          <p className="max-w-3xl text-sm text-muted-foreground">
            Une phase par étape de la compétition (poules, championnat, playoffs…). Génère le tableau depuis la liste des
            participants, puis planifie chaque match (date, heure, BO) : c’est ce qui alimente l’onglet « Planning » du site, le
            bandeau et l’accueil. Les scores se saisissent au même endroit, une fois le match joué : les vainqueurs avancent
            tout seuls et le classement se met à jour. Un bracket hébergé ailleurs se renseigne dans « Informations » (lien
            externe).
          </p>
          {errors.stages && (
            <p id="stages-message" role="alert" className="text-sm text-primary">
              {errors.stages}
            </p>
          )}
          {errors.participants && (
            <p id="participants-message" role="alert" className="text-sm text-primary">
              {errors.participants}
            </p>
          )}
          <EventTeams
            stages={form.stages}
            participants={form.participants}
            onChange={(participants) => {
              setForm((current) => ({ ...current, participants }));
              clearError("participants");
            }}
          />
          {form.stages.map((stage, index) => (
            <StageEditor
              key={index}
              stage={stage}
              index={index}
              count={form.stages.length}
              roster={form.participants.map((p) => p.name.trim()).filter(Boolean)}
              leagues={form.stages.flatMap((other, i) =>
                i < index && other.format === "league" ? [{ index: i, label: other.name.trim() || `Phase ${i + 1}` }] : [],
              )}
              linkedMatches={
                stage.format === "league"
                  ? form.stages.flatMap((other, i) => (linkTarget(form.stages, other, i) === index ? other.matches : []))
                  : []
              }
              onChange={(patch) => {
                setForm((current) => ({ ...current, stages: current.stages.map((s, i) => (i === index ? { ...s, ...patch } : s)) }));
                clearError("stages");
              }}
              onRemove={() => {
                if (window.confirm(`Supprimer la phase « ${stage.name || index + 1} » et ses matchs ?`))
                  setForm((current) => ({
                    ...current,
                    stages: reorderStages(
                      current.stages,
                      current.stages.map((_, i) => i).filter((i) => i !== index),
                    ),
                  }));
              }}
              onMove={(direction) =>
                setForm((current) => ({
                  ...current,
                  stages: reorderStages(current.stages, move(current.stages.map((_, i) => i), index, direction)),
                }))
              }
            />
          ))}
          {form.stages.length === 0 && <p className="border border-dashed border-border p-8 text-center text-muted-foreground">Aucune phase pour l’instant.</p>}
          <Button
            type="button"
            variant="outline"
            disabled={form.stages.length >= MAX_STAGES}
            onClick={() =>
              setForm((current) => ({
                ...current,
                stages: [...current.stages, { name: current.stages.length === 0 ? "Playoffs" : "", name_en: "", format: "single_elimination", matches: [], standings: [], points: [], counts_toward: null }],
              }))
            }
          >
            <Plus />
            Ajouter une phase
          </Button>
        </div>
      )}

      {tab === "results" && (
        <div role="tabpanel" id="panel-results" aria-labelledby="tab-results" className="mt-8 max-w-4xl space-y-4">
          <p className="text-sm text-muted-foreground">
            Podium et classement final. Les trois premières places forment le podium ; les suivantes sont listées. Des équipes
            éliminées au même tour partagent une plage : pour les quatre perdants des quarts de finale, saisis la place 5 et
            « jusqu’à » 8.
          </p>
          {errors.results && (
            <p id="results-message" role="alert" className="text-sm text-primary">
              {errors.results}
            </p>
          )}
          {placementSource && (
            <div className="flex flex-wrap items-center gap-3 border border-dashed border-border p-3">
              <Button type="button" variant="outline" onClick={prefillResults}>
                <Wand2 />
                Pré-remplir depuis le bracket
              </Button>
              <p className="min-w-0 flex-1 text-xs text-muted-foreground">
                Reprend le classement de « {placementSource.name || "la phase"} » : vainqueur, finaliste, puis les plages de places
                par tour d’élimination.
              </p>
              {resultsHint && (
                <p role="status" className="w-full text-xs text-primary">
                  {resultsHint}
                </p>
              )}
            </div>
          )}
          {form.results.length > 0 && (
            <div
              aria-hidden="true"
              className="hidden grid-cols-[4rem_4rem_minmax(0,1fr)_minmax(0,1fr)_2.5rem] gap-2 text-[10px] font-semibold uppercase tracking-[.1em] text-muted-foreground sm:grid"
            >
              <span>Place</span>
              <span>Jusqu’à</span>
              <span>Nom</span>
              <span>Détail</span>
              <span />
            </div>
          )}
          <ul className="space-y-2">
            {form.results.map((result, index) => {
              const patch = (change: Partial<ResultForm>) => {
                setForm((c) => ({ ...c, results: c.results.map((r, i) => (i === index ? { ...r, ...change } : r)) }));
                clearError("results");
              };
              return (
                <li key={index} className="grid grid-cols-2 gap-2 sm:grid-cols-[4rem_4rem_minmax(0,1fr)_minmax(0,1fr)_2.5rem]">
                  <input
                    aria-label="Place"
                    inputMode="numeric"
                    placeholder="Place"
                    value={result.place}
                    onChange={(e) => patch({ place: e.target.value })}
                    className={cn(inputClass, "h-10 text-center font-display text-lg tabular-nums")}
                  />
                  <input
                    aria-label="Jusqu’à la place (facultatif)"
                    inputMode="numeric"
                    placeholder="à…"
                    value={result.place_to}
                    onChange={(e) => patch({ place_to: e.target.value })}
                    className={cn(inputClass, "h-10 text-center font-display text-lg tabular-nums")}
                  />
                  <input
                    aria-label="Nom"
                    placeholder="Nom de l’équipe ou du joueur"
                    maxLength={80}
                    value={result.name}
                    onChange={(e) => patch({ name: e.target.value })}
                    className={cn(inputClass, "col-span-2 h-10 sm:col-span-1")}
                  />
                  <input
                    aria-label="Détail"
                    placeholder="Points, dotation… (facultatif)"
                    maxLength={80}
                    value={result.detail}
                    onChange={(e) => patch({ detail: e.target.value })}
                    className={cn(inputClass, "h-10")}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Supprimer la ligne ${index + 1}`}
                    onClick={() => setForm((c) => ({ ...c, results: c.results.filter((_, i) => i !== index) }))}
                  >
                    <Trash2 />
                  </Button>
                </li>
              );
            })}
          </ul>
          <Button
            type="button"
            variant="outline"
            disabled={form.results.length >= 64}
            onClick={() =>
              setForm((c) => ({
                ...c,
                results: [...c.results, { place: String(c.results.length + 1), place_to: "", name: "", detail: "" }],
              }))
            }
          >
            <Plus />
            Ajouter une place
          </Button>
        </div>
      )}

      {tab === "images" && (
        <div role="tabpanel" id="panel-images" aria-labelledby="tab-images" className="mt-8 max-w-3xl space-y-6">
          <p className="text-sm text-muted-foreground">
            Visuels de résultats du graphiste, photos de l’événement… Affichés en galerie sur la page, dans cet ordre.
          </p>
          {errors.images && (
            <p id="images-message" role="alert" className="text-sm text-primary">
              {errors.images}
            </p>
          )}
          {form.images.map((image, index) => (
            <div key={index} className="grid gap-4 border border-border p-4 sm:grid-cols-[minmax(0,1fr)_auto]">
              <div className="space-y-4">
                <ImageField
                  id={`image-${index}`}
                  label={`Visuel ${index + 1}`}
                  hint="Lien vers une image, ou importe un fichier."
                  value={image.url}
                  onChange={(value) => {
                    setForm((c) => ({ ...c, images: c.images.map((im, i) => (i === index ? { ...im, url: value } : im)) }));
                    clearError("images");
                  }}
                  previewAlt={`Aperçu du visuel ${index + 1}`}
                  spec={IMAGE_SPECS.eventImage}
                  previewClassName="max-h-56 w-auto max-w-full object-contain"
                />
                <Field id={`caption-${index}`} label="Légende" hint="Facultatif : lue aussi par les lecteurs d’écran.">
                  <input
                    id={`caption-${index}`}
                    maxLength={200}
                    value={image.caption}
                    onChange={(e) => setForm((c) => ({ ...c, images: c.images.map((im, i) => (i === index ? { ...im, caption: e.target.value } : im)) }))}
                    className={cn(inputClass, "h-10")}
                  />
                </Field>
              </div>
              <div className="flex items-start gap-1 sm:flex-col">
                <Button type="button" variant="ghost" size="icon" aria-label="Monter" disabled={index === 0} onClick={() => setForm((c) => ({ ...c, images: move(c.images, index, -1) }))}>
                  <ArrowUp />
                </Button>
                <Button type="button" variant="ghost" size="icon" aria-label="Descendre" disabled={index === form.images.length - 1} onClick={() => setForm((c) => ({ ...c, images: move(c.images, index, 1) }))}>
                  <ArrowDown />
                </Button>
                <Button type="button" variant="ghost" size="icon" aria-label="Supprimer le visuel" onClick={() => setForm((c) => ({ ...c, images: c.images.filter((_, i) => i !== index) }))}>
                  <Trash2 />
                </Button>
              </div>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            disabled={form.images.length >= 40}
            onClick={() => setForm((c) => ({ ...c, images: [...c.images, { url: "", caption: "" }] }))}
          >
            <Plus />
            Ajouter un visuel
          </Button>
        </div>
      )}

      {dirty && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur">
          <div className="site-container flex items-center justify-between gap-4 py-3">
            <p role="status" className="text-sm">
              Modifications non enregistrées
            </p>
            <Button type="submit" disabled={saving}>
              {saving ? "Enregistrement…" : "Enregistrer"}
            </Button>
          </div>
        </div>
      )}

      <ConfirmDelete
        title={confirmingDelete ? form.title : null}
        question="Supprimer cet événement ?"
        consequence="sera supprimé définitivement avec son bracket, ses résultats et ses visuels, sans possibilité de le récupérer. Pour le retirer seulement du site, repasse-le en brouillon."
        onClose={() => setConfirmingDelete(false)}
        onConfirm={async () => {
          if (!id) return;
          await adminDeleteEvent(id);
          notify("Événement supprimé.");
          navigate("/admin/evenements", { replace: true });
        }}
      />
    </form>
  );
}
