import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Bold, ExternalLink, Heading2, Italic, Link2, List, Quote, Trash2, Upload } from "lucide-react";
import { ConfirmDelete } from "@/components/admin/ConfirmDelete";
import { Field, inputClass } from "@/components/admin/Field";
import { StatusChip } from "@/components/admin/StatusChip";
import { useToast } from "@/components/feedback/Toast";
import { BrushUnderline } from "@/components/ink/Ink";
import { RichText } from "@/components/news/RichText";
import { VideoEmbed } from "@/components/news/VideoEmbed";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/data/http";
import { uploadMedia } from "@/data/media";
import {
  adminCreatePost,
  adminDeletePost,
  adminGetPost,
  adminUpdatePost,
  postStatus,
  type PostAdmin,
  type PostFormat,
  type PostInput,
} from "@/data/posts";
import { useAsync } from "@/hooks/useAsync";
import { formatDate, toLocalInput } from "@/lib/format";
import { cn } from "@/lib/utils";

type Form = {
  title: string;
  title_en: string;
  format: PostFormat;
  excerpt: string;
  excerpt_en: string;
  category: string;
  cover_url: string;
  video_url: string;
  body: string;
  body_en: string;
  slug: string;
  published: boolean;
  publishedAt: string; // valeur d'un <input type="datetime-local">
};

const CATEGORIES = ["Communauté", "Compétition", "Créateurs", "Partenaires", "Événements"];
const LIMITS = { title: 200, excerpt: 400, category: 60 };

const blank = (): Form => ({
  title: "",
  title_en: "",
  format: "article",
  excerpt: "",
  excerpt_en: "",
  category: "",
  cover_url: "",
  video_url: "",
  body: "",
  body_en: "",
  slug: "",
  published: false,
  publishedAt: toLocalInput(new Date()),
});

const fromPost = (post: PostAdmin): Form => ({
  title: post.title,
  title_en: post.title_en ?? "",
  format: post.format,
  excerpt: post.excerpt ?? "",
  excerpt_en: post.excerpt_en ?? "",
  category: post.category ?? "",
  cover_url: post.cover_url ?? "",
  video_url: post.video_url ?? "",
  body: post.body,
  body_en: post.body_en ?? "",
  slug: post.slug,
  published: post.published_at !== null,
  publishedAt: toLocalInput(post.published_at ?? new Date()),
});

const orNull = (value: string) => value.trim() || null;

function toInput(form: Form): PostInput {
  const when = form.publishedAt ? new Date(form.publishedAt) : new Date();
  return {
    title: form.title.trim(),
    title_en: orNull(form.title_en),
    format: form.format,
    excerpt: orNull(form.excerpt),
    excerpt_en: orNull(form.excerpt_en),
    body: form.body,
    body_en: orNull(form.body_en),
    category: orNull(form.category),
    cover_url: orNull(form.cover_url),
    video_url: form.format === "video" ? orNull(form.video_url) : null,
    published_at: form.published ? when.toISOString() : null,
    slug: orNull(form.slug),
  };
}

const isHttpUrl = (value: string) => /^https?:\/\/\S+$/i.test(value.trim());
// Image envoyée depuis l'admin (cf. data/media.ts) : ce n'est pas une URL http(s).
const isMediaPath = (value: string) => /^\/media\/[0-9a-f]{32}\.\w+$/.test(value.trim());
const isValidCoverImage = (value: string) => isHttpUrl(value) || isMediaPath(value);
const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const MAX_UPLOAD_MB = 5;

/** Contrôles avant l'envoi ; le backend revalide tout (ces messages évitent juste un aller-retour). */
function validate(form: Form): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!form.title.trim()) errors.title = "Le titre est obligatoire.";
  if (form.format === "article" && !form.body.trim()) errors.body = "Un article a besoin d’un contenu.";
  if (form.format === "video" && !form.video_url.trim()) errors.video_url = "Un post vidéo a besoin d’un lien.";
  if (form.cover_url.trim() && !isValidCoverImage(form.cover_url))
    errors.cover_url = "Adresse invalide : elle doit commencer par https://";
  if (form.video_url.trim() && !isHttpUrl(form.video_url))
    errors.video_url = "Adresse invalide : elle doit commencer par https://";
  if (form.slug.trim() && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(form.slug.trim()))
    errors.slug = "Lettres minuscules, chiffres et tirets uniquement.";
  return errors;
}

// --- Barre de mise en forme du texte (Markdown léger) -----------------------

type Format = "bold" | "italic" | "link" | "heading" | "list" | "quote";
const TOOLBAR: { key: Format; label: string; icon: typeof Bold }[] = [
  { key: "heading", label: "Titre de section", icon: Heading2 },
  { key: "bold", label: "Gras", icon: Bold },
  { key: "italic", label: "Italique", icon: Italic },
  { key: "link", label: "Lien", icon: Link2 },
  { key: "list", label: "Liste", icon: List },
  { key: "quote", label: "Citation", icon: Quote },
];

/** Applique la mise en forme à la sélection du champ ; renvoie le nouveau texte et la nouvelle sélection. */
function applyFormat(value: string, start: number, end: number, kind: Format) {
  const selected = value.slice(start, end);
  const wrap = (before: string, after: string, placeholder: string) => {
    const inner = selected || placeholder;
    return {
      text: value.slice(0, start) + before + inner + after + value.slice(end),
      from: start + before.length,
      to: start + before.length + inner.length,
    };
  };
  if (kind === "bold") return wrap("**", "**", "texte en gras");
  if (kind === "italic") return wrap("*", "*", "texte en italique");
  if (kind === "link") return wrap("[", "](https://)", "texte du lien");
  const prefix = { heading: "## ", list: "- ", quote: "> " }[kind];
  const lineStart = value.lastIndexOf("\n", start - 1) + 1;
  return {
    text: value.slice(0, lineStart) + prefix + value.slice(lineStart),
    from: start + prefix.length,
    to: end + prefix.length,
  };
}

export function AdminPostEditor() {
  const { id } = useParams();
  const isNew = id === undefined;
  const navigate = useNavigate();
  const { notify } = useToast();
  const loaded = useAsync(() => (id ? adminGetPost(id) : Promise.resolve(null)), [id]);

  const [form, setForm] = useState<Form>(blank);
  const [saved, setSaved] = useState<PostAdmin | null>(null); // dernière version enregistrée
  const [tab, setTab] = useState<"edit" | "preview">("edit");
  const [lang, setLang] = useState<"fr" | "en">("fr");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const coverFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (loaded.data) {
      setForm(fromPost(loaded.data));
      setSaved(loaded.data);
    }
  }, [loaded.data]);

  const update = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    if (errors[key])
      setErrors((current) => Object.fromEntries(Object.entries(current).filter(([name]) => name !== key)));
  };

  const format = (kind: Format) => {
    const field = bodyRef.current;
    if (!field) return;
    const bodyKey = lang === "fr" ? "body" : "body_en";
    const { text, from, to } = applyFormat(form[bodyKey], field.selectionStart, field.selectionEnd, kind);
    update(bodyKey, text);
    requestAnimationFrame(() => {
      field.focus();
      field.setSelectionRange(from, to);
    });
  };

  const uploadCover = async (file: File) => {
    setUploadError(null);
    if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) {
      setUploadError("Format non pris en charge (JPG, PNG, WEBP ou GIF).");
      return;
    }
    if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
      setUploadError(`Fichier trop volumineux (max ${MAX_UPLOAD_MB} Mo).`);
      return;
    }
    setUploading(true);
    try {
      const { url } = await uploadMedia(file);
      update("cover_url", url);
    } catch (failure) {
      setUploadError(failure instanceof Error ? failure.message : "L’import a échoué.");
    } finally {
      setUploading(false);
      if (coverFileRef.current) coverFileRef.current.value = "";
    }
  };

  const future = Boolean(form.published && form.publishedAt && new Date(form.publishedAt).getTime() > Date.now());

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found = validate(form);
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length > 0) {
      setTab("edit");
      setLang("fr"); // les erreurs de validation portent sur les champs FR
      setFormError("Certains champs sont à corriger.");
      return;
    }
    setSaving(true);
    try {
      const result = isNew ? await adminCreatePost(toInput(form)) : await adminUpdatePost(id, toInput(form));
      setSaved(result);
      setForm(fromPost(result));
      notify(
        form.published
          ? future
            ? "Actualité enregistrée — publication programmée."
            : "Actualité enregistrée — visible sur le site."
          : "Actualité enregistrée en brouillon.",
      );
      if (isNew) navigate(`/admin/actualites/${result.id}`, { replace: true });
    } catch (failure) {
      if (failure instanceof ApiError && Object.keys(failure.fields).length > 0) setErrors(failure.fields);
      setFormError(
        failure instanceof ApiError && failure.status === 409
          ? "Cette adresse (slug) est déjà utilisée par une autre actualité."
          : failure instanceof ApiError && failure.status === 401
            ? "Ta session a expiré : reconnecte-toi puis réessaie."
            : failure instanceof Error
              ? failure.message
              : "L’enregistrement a échoué.",
      );
      if (failure instanceof ApiError && failure.status === 409) setErrors({ slug: "Adresse déjà utilisée." });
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
        <p>{loaded.error instanceof ApiError && loaded.error.status === 404 ? "Cette actualité n’existe pas." : "Impossible de charger l’actualité."}</p>
        <Button asChild variant="outline" className="mt-4">
          <Link to="/admin/actualites">Retour à la liste</Link>
        </Button>
      </div>
    );

  const status = saved ? postStatus(saved) : "draft";
  const describe = (key: keyof Form) => (errors[key] ? { "aria-invalid": true, "aria-describedby": `${key}-message` } : {});

  return (
    <form onSubmit={submit} noValidate>
      <Button asChild variant="ghost" size="sm" className="-ml-3">
        <Link to="/admin/actualites">
          <ArrowLeft />
          Actualités
        </Link>
      </Button>

      <header className="mt-2 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="font-display text-4xl">{isNew ? "Nouvelle actualité" : "Modifier l’actualité"}</h1>
            {!isNew && <StatusChip status={status} />}
          </div>
          <BrushUnderline className="mt-1 h-2 w-24 text-primary" />
          {saved?.author && <p className="mt-3 text-xs text-muted-foreground">Créée par {saved.author} · modifiée le {formatDate(saved.updated_at)}</p>}
        </div>
        <div className="flex items-center gap-2">
          {saved && status === "published" && (
            <Button asChild variant="outline">
              <Link to={`/actualites/${saved.slug}`} target="_blank" rel="noopener">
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
          <div className="flex flex-wrap items-center justify-between gap-2">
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
            id="title"
            label="Titre"
            error={lang === "fr" ? errors.title : undefined}
            counter={`${(lang === "fr" ? form.title : form.title_en).length}/${LIMITS.title}`}
          >
            <input
              id="title"
              value={lang === "fr" ? form.title : form.title_en}
              maxLength={LIMITS.title}
              onChange={(e) => update(lang === "fr" ? "title" : "title_en", e.target.value)}
              className={cn(inputClass, "h-11 font-display text-xl")}
              {...describe("title")}
            />
          </Field>

          <Field
            id="excerpt"
            label="Extrait"
            hint="Résumé affiché dans les listes et les aperçus (facultatif)."
            error={lang === "fr" ? errors.excerpt : undefined}
            counter={`${(lang === "fr" ? form.excerpt : form.excerpt_en).length}/${LIMITS.excerpt}`}
          >
            <textarea
              id="excerpt"
              rows={2}
              value={lang === "fr" ? form.excerpt : form.excerpt_en}
              maxLength={LIMITS.excerpt}
              onChange={(e) => update(lang === "fr" ? "excerpt" : "excerpt_en", e.target.value)}
              className={cn(inputClass, "py-2")}
              {...describe("excerpt")}
            />
          </Field>

          {form.format === "video" && (
            <div>
              <Field
                id="video_url"
                label="Lien de la vidéo"
                hint="YouTube, Vimeo, Twitch (vidéo, clip, chaîne) ou TikTok : lisible directement sur le site."
                error={errors.video_url}
              >
                <input
                  id="video_url"
                  type="url"
                  inputMode="url"
                  placeholder="https://www.youtube.com/watch?v=…"
                  value={form.video_url}
                  onChange={(e) => update("video_url", e.target.value)}
                  className={cn(inputClass, "h-10")}
                  {...describe("video_url")}
                />
              </Field>
              {isHttpUrl(form.video_url) && (
                <div className="mt-4">
                  <VideoEmbed
                    url={form.video_url.trim()}
                    title={form.title || "Aperçu de la vidéo"}
                    thumbnailUrl={form.video_url.trim() === saved?.video_url ? saved?.video_thumbnail_url : undefined}
                  />
                </div>
              )}
            </div>
          )}

          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="body" className="text-xs font-semibold uppercase tracking-[.1em]">
                {form.format === "video" ? "Texte d’accompagnement" : "Contenu"}
              </label>
              <div className="flex h-8 rounded-md border border-border p-0.5" role="group" aria-label="Mode d’édition">
                {(["edit", "preview"] as const).map((key) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={tab === key}
                    onClick={() => setTab(key)}
                    className="min-w-20 rounded-sm px-3 text-[11px] font-semibold text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-foreground aria-pressed:text-background"
                  >
                    {key === "edit" ? "Écriture" : "Aperçu"}
                  </button>
                ))}
              </div>
            </div>

            {tab === "edit" ? (
              <>
                <div className="flex gap-1 border border-b-0 border-border bg-surface p-1" role="toolbar" aria-label="Mise en forme">
                  {TOOLBAR.map(({ key, label, icon: Icon }) => (
                    <Button key={key} type="button" variant="ghost" size="icon" className="size-8" aria-label={label} title={label} onClick={() => format(key)}>
                      <Icon />
                    </Button>
                  ))}
                </div>
                <textarea
                  id="body"
                  ref={bodyRef}
                  rows={16}
                  value={lang === "fr" ? form.body : form.body_en}
                  onChange={(e) => update(lang === "fr" ? "body" : "body_en", e.target.value)}
                  className={cn(inputClass, "rounded-t-none py-3 font-mono leading-relaxed")}
                  {...describe("body")}
                />
                <p id="body-message" className={cn("mt-1.5 text-xs", errors.body ? "text-primary" : "text-muted-foreground")}>
                  {(lang === "fr" ? errors.body : undefined) ?? "Sépare les paragraphes par une ligne vide. Mise en forme : **gras**, *italique*, [lien](https://…), ## Titre, - liste, > citation, ![description](https://image)."}
                </p>
              </>
            ) : (
              <div className="min-h-48 border border-border p-5">
                {(lang === "fr" ? form.body : form.body_en).trim() ? (
                  <RichText source={lang === "fr" ? form.body : form.body_en} />
                ) : (
                  <p className="text-sm text-muted-foreground">Rien à afficher pour l’instant.</p>
                )}
              </div>
            )}
          </div>
        </div>

        <aside className="space-y-6 xl:border-l xl:border-border xl:pl-8">
          <fieldset>
            <legend className="mb-1.5 text-xs font-semibold uppercase tracking-[.1em]">Format</legend>
            <div className="grid grid-cols-2 rounded-md border border-border p-0.5">
              {([["article", "Article"], ["video", "Vidéo"]] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={form.format === key}
                  onClick={() => update("format", key)}
                  className="h-8 rounded-sm text-xs font-semibold text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-foreground aria-pressed:text-background"
                >
                  {label}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="space-y-3">
            <legend className="mb-1.5 text-xs font-semibold uppercase tracking-[.1em]">Publication</legend>
            {([[false, "Brouillon", "Invisible du public."], [true, "Publié", "Visible sur le site à la date choisie."]] as const).map(([value, label, help]) => (
              <label key={label} className="flex cursor-pointer items-start gap-3 text-sm">
                <input
                  type="radio"
                  name="publication"
                  checked={form.published === value}
                  onChange={() => update("published", value)}
                  className="mt-1 size-4 accent-primary"
                />
                <span>
                  <span className="font-medium">{label}</span>
                  <span className="block text-xs text-muted-foreground">{help}</span>
                </span>
              </label>
            ))}
            {form.published && (
              <Field
                id="publishedAt"
                label="Date de publication"
                hint={future ? "Date à venir : l’actualité sera programmée." : "Modifiable pour antidater ou programmer."}
              >
                <input
                  id="publishedAt"
                  type="datetime-local"
                  value={form.publishedAt}
                  onChange={(e) => update("publishedAt", e.target.value)}
                  className={cn(inputClass, "h-10")}
                />
              </Field>
            )}
          </fieldset>

          <Field id="category" label="Catégorie" hint="Facultatif — s’affiche au-dessus du titre." error={errors.category}>
            <input
              id="category"
              list="category-suggestions"
              value={form.category}
              maxLength={LIMITS.category}
              onChange={(e) => update("category", e.target.value)}
              className={cn(inputClass, "h-10")}
              {...describe("category")}
            />
            <datalist id="category-suggestions">
              {CATEGORIES.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </Field>

          <Field
            id="cover_url"
            label="Image de couverture"
            hint={`Lien vers une image (16:9 conseillé), ou importe un fichier — JPG, PNG, WEBP ou GIF, ${MAX_UPLOAD_MB} Mo maximum.`}
            error={errors.cover_url ?? uploadError ?? undefined}
          >
            <div className="flex gap-2">
              <input
                id="cover_url"
                type="url"
                inputMode="url"
                placeholder="https://…"
                value={form.cover_url}
                onChange={(e) => update("cover_url", e.target.value)}
                className={cn(inputClass, "h-10")}
                {...describe("cover_url")}
              />
              <Button
                type="button"
                variant="outline"
                className="h-10 shrink-0 px-3"
                disabled={uploading}
                onClick={() => coverFileRef.current?.click()}
              >
                <Upload />
                {uploading ? "Import…" : "Importer"}
              </Button>
              <input
                ref={coverFileRef}
                type="file"
                accept={ACCEPTED_IMAGE_TYPES.join(",")}
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void uploadCover(file);
                }}
              />
            </div>
            {isValidCoverImage(form.cover_url) && (
              <img
                key={form.cover_url}
                src={form.cover_url.trim()}
                alt="Aperçu de la couverture"
                referrerPolicy="no-referrer"
                onError={(e) => (e.currentTarget.style.display = "none")}
                className="mt-3 aspect-[16/9] w-full border border-border object-cover"
              />
            )}
          </Field>

          <Field
            id="slug"
            label="Adresse (slug)"
            hint={isNew ? "Générée depuis le titre si laissée vide." : "Modifier l’adresse casse les liens déjà partagés."}
            error={errors.slug}
          >
            <input
              id="slug"
              value={form.slug}
              onChange={(e) => update("slug", e.target.value)}
              className={cn(inputClass, "h-10 font-mono")}
              {...describe("slug")}
            />
          </Field>

          {!isNew && (
            <Button type="button" variant="outline" className="w-full" onClick={() => setConfirmingDelete(true)}>
              <Trash2 />
              Supprimer l’actualité
            </Button>
          )}
        </aside>
      </div>

      <ConfirmDelete
        title={confirmingDelete ? form.title : null}
        onClose={() => setConfirmingDelete(false)}
        onConfirm={async () => {
          if (!id) return;
          await adminDeletePost(id);
          notify("Actualité supprimée.");
          navigate("/admin/actualites", { replace: true });
        }}
      />
    </form>
  );
}
