import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Field, inputClass } from "@/components/admin/Field";
import { ImageField } from "@/components/admin/ImageField";
import { MarkdownEditor } from "@/components/admin/MarkdownEditor";
import { PageHero } from "@/components/da/PageHero";
import { NewsScene } from "@/components/da/scenes";
import { useToast } from "@/components/feedback/Toast";
import { InfoTip } from "@/components/ui/info-tip";
import { useI18n } from "@/contexts/AppProviders";
import { uploadCommunityMedia } from "@/data/media";
import { ApiError } from "@/data/http";
import {
  createMyPost,
  getMyPost,
  updateMyPost,
  type CommunityPostInput,
  type PostAdmin,
  type PostFormat,
} from "@/data/posts";
import { useAsync } from "@/hooks/useAsync";
import { usePageMeta } from "@/hooks/usePageMeta";
import { usePageMotion } from "@/hooks/usePageMotion";
import { IMAGE_SPECS } from "@/lib/imageSpecs";
import { isHttpUrl, isImageUrl } from "@/lib/validation";
import { cn } from "@/lib/utils";
import { ContributorGate, ContributorSteps } from "@/pages/Contribute";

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
};

const CATEGORIES = ["Communauté", "Compétition", "Créateurs", "Événements"];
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
});

const orNull = (value: string) => value.trim() || null;

const toInput = (form: Form, submit: boolean): CommunityPostInput => ({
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
  submit,
});

export function ContributeEditor() {
  const { t } = useI18n();
  const c = t.contribute;
  const { id } = useParams();
  usePageMeta(`${id ? c.editTitle : c.newTitle} - Le Cercle`, undefined, { noindex: true });
  const root = useRef<HTMLElement>(null);
  usePageMotion(root);
  return (
    <main id="main-content" ref={root}>
      <PageHero
        scene={<NewsScene />}
        breadcrumb={id ? c.editTitle : c.newTitle}
        eyebrow={c.eyebrow}
        title={id ? c.editTitle : c.newTitle}
        lede={c.lede}
      />
      <section className="psec wrap" aria-label={id ? c.editTitle : c.newTitle}>
        <ContributorGate>
          <Editor />
        </ContributorGate>
      </section>
    </main>
  );
}

function Editor() {
  const { t } = useI18n();
  const { notify } = useToast();
  const c = t.contribute;
  const e = c.editor;
  const { id } = useParams();
  const isNew = id === undefined;
  const navigate = useNavigate();
  const loaded = useAsync(() => (id ? getMyPost(id) : Promise.resolve(null)), [id]);

  const [form, setForm] = useState<Form>(blank);
  const [saved, setSaved] = useState<PostAdmin | null>(null);
  const [lang, setLang] = useState<"fr" | "en">("fr");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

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

  const validate = (): Record<string, string> => {
    const found: Record<string, string> = {};
    if (!form.title.trim()) found.title = e.errors.title;
    if (form.format === "article" && !form.body.trim()) found.body = e.errors.body;
    if (form.format === "video" && !form.video_url.trim()) found.video_url = e.errors.videoUrl;
    if (form.cover_url.trim() && !isImageUrl(form.cover_url)) found.cover_url = e.errors.url;
    if (form.video_url.trim() && !isHttpUrl(form.video_url)) found.video_url = e.errors.url;
    return found;
  };

  const save = async (submit: boolean) => {
    const found = validate();
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length > 0) {
      setFormError(e.errors.form);
      return;
    }
    setSaving(true);
    try {
      const result = isNew ? await createMyPost(toInput(form, submit)) : await updateMyPost(id, toInput(form, submit));
      setSaved(result);
      setForm(fromPost(result));
      if (submit) {
        notify(e.submitted);
        navigate("/contribuer", { replace: true });
      } else {
        notify(result.review_status === "rejected" ? e.saved : e.savedDraft);
        if (isNew) navigate(`/contribuer/${result.id}`, { replace: true });
      }
    } catch (failure) {
      if (failure instanceof ApiError && Object.keys(failure.fields).length > 0) setErrors(failure.fields);
      setFormError(
        failure instanceof ApiError && failure.status === 401
          ? e.errors.session
          : failure instanceof ApiError && failure.status !== 422
            ? failure.message // 409 (trop d'actualités en attente), 403… : le message de l'API est explicite
            : e.errors.generic,
      );
    } finally {
      setSaving(false);
    }
  };

  if (!isNew && loaded.loading && !saved) return <div className="skeleton-block" role="status" aria-label={t.loading} />;
  if (!isNew && loaded.error)
    return (
      <div className="notice">
        <p>{loaded.error instanceof ApiError && loaded.error.status === 404 ? c.notFound : c.error}</p>
        <Link className="btn btn-ghost" to="/contribuer">
          {c.back}
        </Link>
      </div>
    );

  const status = saved?.review_status ?? null;
  const describe = (key: keyof Form) => (errors[key] ? { "aria-invalid": true, "aria-describedby": `${key}-message` } : {});
  const titleKey = lang === "fr" ? "title" : "title_en";
  const excerptKey = lang === "fr" ? "excerpt" : "excerpt_en";
  const bodyKey = lang === "fr" ? "body" : "body_en";

  return (
    <>
      <div className="mine-bar">
        <Link className="btn btn-ghost" to="/contribuer">
          <ArrowLeft className="size-4" aria-hidden="true" />
          {c.back}
        </Link>
      </div>

      <div className="contrib-layout">
        <form
          className="form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            // Entrée dans un champ : le geste le moins engageant (brouillon, ou mise à jour d'une demande déjà envoyée).
            void save(status === "pending");
          }}
        >
          {status === "approved" && <p className="contrib-warning">{e.warnApproved}</p>}
          {status === "pending" && <p className="contrib-warning">{e.infoPending}</p>}
          {status === "rejected" && (
            <p className="contrib-warning">
              {e.infoRejected}
              {saved?.review_note && (
                <>
                  <br />
                  <b>{c.reviewNote} :</b> {saved.review_note}
                </>
              )}
            </p>
          )}

          <fieldset>
            <legend className="eyebrow inline-flex items-center gap-1.5">
              {e.format}
              <InfoTip>{e.formatTip}</InfoTip>
            </legend>
            <div className="format-switch mt-2" role="group" aria-label={e.format}>
              {(["article", "video"] as const).map((key) => (
                <button key={key} type="button" aria-pressed={form.format === key} onClick={() => update("format", key)}>
                  {key === "article" ? e.article : e.video}
                </button>
              ))}
            </div>
          </fieldset>

          <div className="flex h-9 w-fit rounded-md border border-border p-0.5" role="group" aria-label="FR / EN">
            {(["fr", "en"] as const).map((key) => (
              <button
                key={key}
                type="button"
                aria-pressed={lang === key}
                onClick={() => setLang(key)}
                className="min-w-14 rounded-sm px-3 text-xs font-semibold text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-foreground aria-pressed:text-background"
              >
                {key.toUpperCase()}
              </button>
            ))}
          </div>
          {lang === "en" && <p className="text-xs text-muted-foreground">{e.englishHint}</p>}

          <Field
            id="title"
            label={e.title}
            className="field"
            error={lang === "fr" ? errors.title : undefined}
            counter={`${form[titleKey].length}/${LIMITS.title}`}
          >
            <input
              id="title"
              value={form[titleKey]}
              maxLength={LIMITS.title}
              onChange={(ev) => update(titleKey, ev.target.value)}
              className={cn(inputClass, "h-11")}
              {...describe("title")}
            />
          </Field>

          <Field
            id="excerpt"
            label={e.excerpt}
            className="field"
            hint={e.excerptHint}
            counter={`${form[excerptKey].length}/${LIMITS.excerpt}`}
          >
            <textarea
              id="excerpt"
              rows={2}
              value={form[excerptKey]}
              maxLength={LIMITS.excerpt}
              onChange={(ev) => update(excerptKey, ev.target.value)}
              className={cn(inputClass, "py-2")}
            />
          </Field>

          {form.format === "video" && (
            <Field id="video_url" label={e.videoUrl} className="field" hint={e.videoHint} error={errors.video_url}>
              <input
                id="video_url"
                type="url"
                inputMode="url"
                placeholder="https://www.youtube.com/watch?v=…"
                value={form.video_url}
                onChange={(ev) => update("video_url", ev.target.value)}
                className={cn(inputClass, "h-10")}
                {...describe("video_url")}
              />
            </Field>
          )}

          <MarkdownEditor
            id="body"
            label={form.format === "video" ? e.bodyVideo : e.body}
            value={form[bodyKey]}
            onChange={(value) => update(bodyKey, value)}
            error={lang === "fr" ? errors.body : undefined}
            text={e.md}
            rows={14}
          />

          <Field id="category" label={e.category} className="field" hint={e.categoryHint} error={errors.category}>
            <input
              id="category"
              list="contrib-categories"
              value={form.category}
              maxLength={LIMITS.category}
              onChange={(ev) => update("category", ev.target.value)}
              className={cn(inputClass, "h-10")}
            />
            <datalist id="contrib-categories">
              {CATEGORIES.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </Field>

          <ImageField
            id="cover_url"
            label={e.cover}
            hint={e.coverHint}
            value={form.cover_url}
            onChange={(value) => update("cover_url", value)}
            error={errors.cover_url}
            previewAlt={e.cover}
            spec={IMAGE_SPECS.postCover}
            uploader={uploadCommunityMedia}
            guide={false}
          />

          {formError && (
            <p role="alert" className="form-alert">
              {formError}
            </p>
          )}

          <div className="contrib-actions">
            {(status === null || status === "draft") && (
              <>
                <button type="button" className="btn btn-ghost" disabled={saving} onClick={() => void save(false)}>
                  {saving ? e.saving : e.saveDraft}
                </button>
                <button type="button" className="btn btn-ink" disabled={saving} onClick={() => void save(true)}>
                  {e.submit}
                </button>
              </>
            )}
            {status === "pending" && (
              <>
                <button type="button" className="btn btn-ink" disabled={saving} onClick={() => void save(true)}>
                  {saving ? e.saving : e.save}
                </button>
                <button type="button" className="btn btn-ghost" disabled={saving} onClick={() => void save(false)}>
                  {e.backToDraft}
                </button>
              </>
            )}
            {status === "rejected" && (
              <>
                <button type="button" className="btn btn-ghost" disabled={saving} onClick={() => void save(false)}>
                  {saving ? e.saving : e.save}
                </button>
                <button type="button" className="btn btn-ink" disabled={saving} onClick={() => void save(true)}>
                  {e.resubmit}
                </button>
              </>
            )}
            {status === "approved" && (
              <button type="button" className="btn btn-ink" disabled={saving} onClick={() => void save(true)}>
                {saving ? e.saving : e.updateOnline}
              </button>
            )}
          </div>
        </form>
        <ContributorSteps />
      </div>
    </>
  );
}
