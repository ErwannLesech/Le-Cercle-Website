import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Check, ExternalLink, Trash2, X } from "lucide-react";
import { ConfirmDelete } from "@/components/admin/ConfirmDelete";
import { Field, SLUG_TIP, inputClass } from "@/components/admin/Field";
import { ImageField } from "@/components/admin/ImageField";
import { MarkdownEditor } from "@/components/admin/MarkdownEditor";
import { IMAGE_SPECS } from "@/lib/imageSpecs";
import { StatusChip } from "@/components/admin/StatusChip";
import { useToast } from "@/components/feedback/Toast";
import { BrushUnderline } from "@/components/ink/Ink";
import { VideoEmbed } from "@/components/news/VideoEmbed";
import { Button } from "@/components/ui/button";
import { InfoTip } from "@/components/ui/info-tip";
import { ApiError } from "@/data/http";
import {
  adminApprovePost,
  adminCreatePost,
  adminDeletePost,
  adminGetPost,
  adminRejectPost,
  adminUpdatePost,
  postStatus,
  type PostAdmin,
  type PostFormat,
  type PostInput,
} from "@/data/posts";
import { useAsync } from "@/hooks/useAsync";
import { formatDate, toLocalInput } from "@/lib/format";
import { isHttpUrl, isImageUrl } from "@/lib/validation";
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

/** Contrôles avant l'envoi ; le backend revalide tout (ces messages évitent juste un aller-retour). */
function validate(form: Form): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!form.title.trim()) errors.title = "Le titre est obligatoire.";
  if (form.format === "article" && !form.body.trim()) errors.body = "Un article a besoin d’un contenu.";
  if (form.format === "video" && !form.video_url.trim()) errors.video_url = "Un post vidéo a besoin d’un lien.";
  if (form.cover_url.trim() && !isImageUrl(form.cover_url))
    errors.cover_url = "Adresse invalide : elle doit commencer par https://";
  if (form.video_url.trim() && !isHttpUrl(form.video_url))
    errors.video_url = "Adresse invalide : elle doit commencer par https://";
  if (form.slug.trim() && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(form.slug.trim()))
    errors.slug = "Lettres minuscules, chiffres et tirets uniquement.";
  return errors;
}

export function AdminPostEditor() {
  const { id } = useParams();
  const isNew = id === undefined;
  const navigate = useNavigate();
  const { notify } = useToast();
  const loaded = useAsync(() => (id ? adminGetPost(id) : Promise.resolve(null)), [id]);

  const [form, setForm] = useState<Form>(blank);
  const [saved, setSaved] = useState<PostAdmin | null>(null); // dernière version enregistrée
  const [lang, setLang] = useState<"fr" | "en">("fr");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const [moderating, setModerating] = useState(false);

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

  /** Valide ou refuse une actualité de la communauté ; le résultat remplace la version affichée. */
  const moderate = async (action: "approve" | "reject") => {
    if (!id) return;
    setModerating(true);
    setFormError(null);
    try {
      const result = action === "approve" ? await adminApprovePost(id) : await adminRejectPost(id, note.trim() || null);
      setSaved(result);
      setForm(fromPost(result));
      setRejecting(false);
      setNote("");
      notify(action === "approve" ? "Actualité publiée sur le site." : "Actualité renvoyée à son auteur.");
    } catch (failure) {
      setFormError(failure instanceof Error ? failure.message : "L’opération a échoué.");
    } finally {
      setModerating(false);
    }
  };

  const future = Boolean(form.published && form.publishedAt && new Date(form.publishedAt).getTime() > Date.now());

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found = validate(form);
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length > 0) {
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
            ? "Actualité enregistrée - publication programmée."
            : "Actualité enregistrée - visible sur le site."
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
  const community = saved?.source === "community";
  // Une actualité de la communauté n'est publiée que par la modération : pas de choix de date tant
  // qu'elle n'est pas validée.
  const moderated = community && saved?.review_status !== "approved";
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
          {saved?.author && (
            <p className="mt-3 text-xs text-muted-foreground">
              {community ? "Proposée par" : "Créée par"} {saved.author} · modifiée le {formatDate(saved.updated_at)}
            </p>
          )}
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
                Facultatif : sans version anglaise, le texte français est affiché.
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

          <MarkdownEditor
            id="body"
            label={form.format === "video" ? "Texte d’accompagnement" : "Contenu"}
            value={lang === "fr" ? form.body : form.body_en}
            onChange={(value) => update(lang === "fr" ? "body" : "body_en", value)}
            error={lang === "fr" ? errors.body : undefined}
          />
        </div>

        <aside className="space-y-6 xl:border-l xl:border-border xl:pl-8">
          {community && saved && (
            <section aria-label="Modération" className="space-y-3 border border-border bg-surface p-4">
              <p className="text-xs font-semibold uppercase tracking-[.1em] text-primary">Actualité de la communauté</p>
              {saved.review_status === "pending" && (
                <>
                  <p className="text-sm text-muted-foreground">
                    Relis le texte, puis publie-le ou renvoie-le à {saved.author ?? "son auteur"} avec un message.
                  </p>
                  {rejecting ? (
                    <div className="space-y-2">
                      <label htmlFor="review-note" className="text-xs font-semibold uppercase tracking-[.1em]">
                        Motif du refus (facultatif)
                      </label>
                      <textarea
                        id="review-note"
                        rows={3}
                        maxLength={500}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        className={cn(inputClass, "py-2")}
                        placeholder="Ce que l’auteur doit corriger."
                      />
                      <div className="flex gap-2">
                        <Button type="button" variant="outline" size="sm" disabled={moderating} onClick={() => void moderate("reject")}>
                          <X />
                          Confirmer le refus
                        </Button>
                        <Button type="button" variant="ghost" size="sm" onClick={() => setRejecting(false)}>
                          Annuler
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" size="sm" disabled={moderating} onClick={() => void moderate("approve")}>
                        <Check />
                        Publier
                      </Button>
                      <Button type="button" variant="outline" size="sm" disabled={moderating} onClick={() => setRejecting(true)}>
                        <X />
                        Refuser
                      </Button>
                    </div>
                  )}
                  <p className="text-[11px] text-muted-foreground">
                    Les modifications du formulaire ne sont prises en compte qu’après « Enregistrer ».
                  </p>
                </>
              )}
              {saved.review_status === "rejected" && (
                <p className="text-sm text-muted-foreground">
                  Renvoyée à l’auteur{saved.review_note ? ` - « ${saved.review_note} »` : ""}. Elle reviendra ici s’il la renvoie.
                </p>
              )}
              {saved.review_status === "approved" && (
                <p className="text-sm text-muted-foreground">
                  Validée. Si l’auteur la modifie, elle repassera « à confirmer » et sera retirée du site le temps de la relecture.
                </p>
              )}
            </section>
          )}

          <fieldset>
            <legend className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[.1em]">
              Format
              <InfoTip label="Aide : format">
                « Vidéo » place un lecteur (YouTube, Vimeo, Twitch ou TikTok) au-dessus du texte. « Article » est un texte seul.
              </InfoTip>
            </legend>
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

          {!moderated && (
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
          )}

          <Field id="category" label="Catégorie" hint="Facultatif : s’affiche au-dessus du titre." error={errors.category}>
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

          <ImageField
            id="cover_url"
            label="Image de couverture"
            hint="Lien vers une image, ou importe un fichier."
            value={form.cover_url}
            onChange={(value) => update("cover_url", value)}
            error={errors.cover_url}
            previewAlt="Aperçu de la couverture"
            spec={IMAGE_SPECS.postCover}
          />

          <Field
            id="slug"
            label="Adresse (slug)"
            hint={isNew ? "Générée depuis le titre si laissée vide." : "Modifier l’adresse casse les liens déjà partagés."}
            tip={SLUG_TIP}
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
