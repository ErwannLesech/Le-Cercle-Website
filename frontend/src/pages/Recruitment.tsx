import { useEffect, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { Check, Send } from "lucide-react";
import { Field, inputClass } from "@/components/admin/Field";
import { Gong } from "@/components/da/Gong";
import { PageHero } from "@/components/da/PageHero";
import { RecruitScene } from "@/components/da/scenes";
import { RolePicker } from "@/components/recruitment/RolePicker";
import { useI18n } from "@/contexts/AppProviders";
import { ApiError } from "@/data/http";
import {
  LIMITS,
  LINK_KIND,
  LINK_REQUIRED_ROLES,
  RETENTION_MONTHS,
  ROLE_KEYS,
  submitApplication,
  type RoleKey,
} from "@/data/recruitment";
import { usePageMeta } from "@/hooks/usePageMeta";
import { usePageMotion } from "@/hooks/usePageMotion";
import { cn } from "@/lib/utils";

type Form = {
  role: RoleKey | null;
  handle: string;
  contact: string;
  link: string;
  motivation: string;
  consent: boolean;
  /** Piège à robots : invisible, donc toujours vide chez un humain. */
  website: string;
};
type FieldKey = "role" | "handle" | "contact" | "link" | "motivation" | "consent";
type Errors = Partial<Record<FieldKey, string>>;

const FIELD_ORDER: FieldKey[] = ["role", "handle", "contact", "link", "motivation", "consent"];
const blank = (): Form => ({ role: null, handle: "", contact: "", link: "", motivation: "", consent: false, website: "" });

/** « Entre %1 et %2 » → valeurs ; « %s » → première valeur. */
const fill = (template: string, ...values: (string | number)[]) =>
  template.replace(/%(\d|s)/g, (_, key: string) => String(values[key === "s" ? 0 : Number(key) - 1] ?? ""));

const isHttpUrl = (value: string) => /^https?:\/\/\S+$/i.test(value.trim());
// Comme le backend : espaces normalisés, longueur comptée en caractères (pas en unités UTF-16).
const lineLength = (value: string) => Array.from(value.split(/\s+/).filter(Boolean).join(" ")).length;

export function Recruitment() {
  const { t } = useI18n();
  const r = t.recruitment;
  usePageMeta(`${t.nav.recruitment} - Le Cercle`, r.intro);
  const reduceMotion = useReducedMotion();
  const root = useRef<HTMLElement>(null);
  usePageMotion(root);
  // Les puces de l'accueil et le bandeau des créateurs mènent ici avec `?role=` : le rôle est déjà choisi.
  const [params] = useSearchParams();
  const wanted = params.get("role");
  const [form, setForm] = useState<Form>(() => ({
    ...blank(),
    role: ROLE_KEYS.find((key) => key === wanted) ?? null,
  }));
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<{ handle: string } | null>(null);
  const successRef = useRef<HTMLHeadingElement>(null);

  // La confirmation remplace le formulaire : on y amène le focus (lecteurs d'écran, clavier).
  useEffect(() => {
    if (sent) successRef.current?.focus();
  }, [sent]);

  const linkKind = form.role ? LINK_KIND[form.role] : "other";
  const linkRequired = form.role !== null && LINK_REQUIRED_ROLES.includes(form.role);
  const linkCopy = r.links[linkKind];
  const motivationHint = r.roles[form.role ?? "other"].hint;
  const motivationLength = Array.from(form.motivation.trim()).length;

  const update = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    if (key in errors) setErrors((current) => ({ ...current, [key]: undefined }));
    setFormError(null); // le bandeau d'erreur date de l'envoi précédent
  };

  /** Mêmes règles que le backend (app/models/application.py), pour éviter un aller-retour. */
  const validate = (): Errors => {
    const found: Errors = {};
    if (!form.role) found.role = r.errors.role;
    const { handle, contact, motivation } = LIMITS;
    const handleLength = lineLength(form.handle);
    if (handleLength < handle.min || handleLength > handle.max) found.handle = fill(r.errors.handle, handle.min, handle.max);
    const contactLength = lineLength(form.contact);
    if (contactLength < contact.min || contactLength > contact.max)
      found.contact = fill(r.errors.contact, contact.min, contact.max);
    if (!form.link.trim()) {
      if (linkRequired) found.link = r.errors.linkRequired;
    } else if (!isHttpUrl(form.link)) found.link = r.errors.linkInvalid;
    if (motivationLength < motivation.min || motivationLength > motivation.max)
      found.motivation = fill(r.errors.motivation, motivation.min, motivation.max);
    if (!form.consent) found.consent = r.errors.consent;
    return found;
  };

  const focusFirst = (found: Errors) => {
    const first = FIELD_ORDER.find((key) => found[key]);
    if (first) requestAnimationFrame(() => document.getElementById(first)?.focus());
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending) return;
    const found = validate();
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length > 0) {
      setFormError(r.errors.form);
      focusFirst(found);
      return;
    }
    setSending(true);
    try {
      await submitApplication({
        role_sought: form.role as RoleKey, // non nul : validé juste au-dessus
        handle: form.handle,
        contact: form.contact,
        motivation: form.motivation,
        link: form.link.trim() || null,
        consent: form.consent,
        website: form.website,
      });
      setSent({ handle: form.handle.trim() });
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 422) {
        // Les messages du serveur sont en français : on affiche le nôtre, dans la langue du site.
        const fromServer: Errors = {};
        for (const key of Object.keys(failure.fields)) {
          const field = (key === "role_sought" ? "role" : key) as FieldKey;
          if (FIELD_ORDER.includes(field)) fromServer[field] = r.errors.invalidField;
        }
        setErrors(fromServer);
        setFormError(r.errors.form);
        focusFirst(fromServer);
      } else if (failure instanceof ApiError && failure.status === 429) setFormError(r.errors.rateLimited);
      else if (failure instanceof TypeError) setFormError(r.errors.network);
      else setFormError(r.errors.generic);
    } finally {
      setSending(false);
    }
  };

  const restart = () => {
    setForm(blank());
    setErrors({});
    setFormError(null);
    setSent(null);
  };

  const describe = (key: FieldKey) => (errors[key] ? { "aria-invalid": true, "aria-describedby": `${key}-message` } : {});

  const roleName = form.role ? r.roles[form.role].label : r.roles.player.label;

  return (
    <main id="main-content" ref={root}>
      <PageHero
        scene={<RecruitScene />}
        overlay={<Gong />}
        breadcrumb={t.nav.recruitment}
        eyebrow={t.da.heroes.recruitment.eyebrow}
        title={t.nav.recruitment}
        lede={t.da.heroes.recruitment.lede}
      />

      <section className="psec wrap">
        <div className="recruit-layout">
          {sent ? (
            <section aria-live="polite" className="form sent">
              <motion.div
                aria-hidden="true"
                initial={reduceMotion ? false : { scale: 1.7, opacity: 0, rotate: -12 }}
                animate={{ scale: 1, opacity: 1, rotate: -4 }}
                transition={{ type: "spring", stiffness: 260, damping: 16 }}
                className="hanko"
              >
                <Check className="size-8" strokeWidth={2} />
              </motion.div>
              <h2 ref={successRef} tabIndex={-1} className="display sent-title">
                {r.success.title}
              </h2>
              <p className="sent-text">{fill(r.success.text, sent.handle)}</p>
              <div>
                <button type="button" className="btn btn-ghost" onClick={restart}>
                  {r.success.again}
                </button>
              </div>
            </section>
          ) : (
            <div className="min-w-0">
              <div className="shead">
                <div>
                  <p className="eyebrow">{t.da.recruitForm.openRoles}</p>
                  <h2>{r.rolesTitle}</h2>
                </div>
              </div>
              <form onSubmit={submit} noValidate className="recruit-form">
                <RolePicker value={form.role} onChange={(role) => update("role", role)} error={errors.role} />

                <div className="form">
                  <div>
                    <p className="eyebrow">{r.aboutTitle}</p>
                    <b className="display form-role">
                      {t.da.recruitForm.role} <span>{roleName}</span>
                    </b>
                  </div>
                  <div className="two">
                    <Field id="handle" label={r.handle.label} hint={r.handle.hint} error={errors.handle} className="field">
                      <input
                        id="handle"
                        value={form.handle}
                        maxLength={LIMITS.handle.max}
                        autoComplete="nickname"
                        onChange={(e) => update("handle", e.target.value)}
                        className={cn(inputClass, "h-11")}
                        {...describe("handle")}
                      />
                    </Field>
                    <Field id="contact" label={r.contact.label} hint={r.contact.hint} error={errors.contact} className="field">
                      <input
                        id="contact"
                        value={form.contact}
                        maxLength={LIMITS.contact.max}
                        autoComplete="off"
                        placeholder={r.contact.placeholder}
                        onChange={(e) => update("contact", e.target.value)}
                        className={cn(inputClass, "h-11")}
                        {...describe("contact")}
                      />
                    </Field>
                  </div>

                  <Field
                    id="link"
                    label={linkRequired ? linkCopy.label : `${linkCopy.label} (${r.optional})`}
                    hint={linkCopy.hint}
                    error={errors.link}
                    className="field"
                  >
                    <input
                      id="link"
                      type="url"
                      inputMode="url"
                      value={form.link}
                      maxLength={LIMITS.link.max}
                      autoComplete="off"
                      placeholder={linkCopy.placeholder}
                      onChange={(e) => update("link", e.target.value)}
                      className={cn(inputClass, "h-11")}
                      {...describe("link")}
                    />
                  </Field>

                  <Field
                    id="motivation"
                    label={r.motivationLabel}
                    hint={motivationHint}
                    error={errors.motivation}
                    counter={`${motivationLength}/${LIMITS.motivation.max} ${r.characters}`}
                    className="field"
                  >
                    <textarea
                      id="motivation"
                      rows={8}
                      value={form.motivation}
                      onChange={(e) => update("motivation", e.target.value)}
                      className={cn(inputClass, "py-3 leading-relaxed")}
                      {...describe("motivation")}
                    />
                  </Field>

                  {/* Piège à robots : hors écran et ignoré des lecteurs d'écran ; seuls les scripts le remplissent. */}
                  <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
                    <label>
                      Website
                      <input
                        name="website"
                        tabIndex={-1}
                        autoComplete="off"
                        value={form.website}
                        onChange={(e) => update("website", e.target.value)}
                      />
                    </label>
                  </div>

                  <div>
                    <label className="consent">
                      <input
                        id="consent"
                        type="checkbox"
                        checked={form.consent}
                        onChange={(e) => update("consent", e.target.checked)}
                        className="accent-primary"
                        {...describe("consent")}
                      />
                      <span>{fill(r.consent, RETENTION_MONTHS)}</span>
                    </label>
                    {errors.consent && (
                      <p id="consent-message" role="alert" className="field-error">
                        {errors.consent}
                      </p>
                    )}
                  </div>

                  {formError && (
                    <p role="alert" className="form-alert">
                      {formError}
                    </p>
                  )}
                  <div>
                    <button type="submit" className="btn btn-ink" disabled={sending}>
                      <Send className="size-4" aria-hidden="true" />
                      {sending ? r.sending : r.submit}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          )}

          <aside className="recruit-aside">
            <h2 className="eyebrow">{r.stepsTitle}</h2>
            <ol>
              {r.steps.map((step, index) => (
                <li key={step.title}>
                  <i>{String(index + 1).padStart(2, "0")}</i>
                  <div>
                    <b>{step.title}</b>
                    <p>{step.text}</p>
                  </div>
                </li>
              ))}
            </ol>
            <p className="privacy">{r.privacy}</p>
          </aside>
        </div>
      </section>
    </main>
  );
}
