import { useEffect, useRef, useState, type FormEvent } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Check, Send } from "lucide-react";
import { Field, inputClass } from "@/components/admin/Field";
import { BrushUnderline, SnakeRing } from "@/components/ink/Ink";
import { RolePicker } from "@/components/recruitment/RolePicker";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/contexts/AppProviders";
import { ApiError } from "@/data/http";
import {
  LIMITS,
  LINK_KIND,
  LINK_REQUIRED_ROLES,
  RETENTION_MONTHS,
  submitApplication,
  type RoleKey,
} from "@/data/recruitment";
import { usePageMeta } from "@/hooks/usePageMeta";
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
  usePageMeta(`${t.nav.recruitment} — Le Cercle`, r.intro);
  const reduceMotion = useReducedMotion();
  const [form, setForm] = useState<Form>(blank);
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

  return (
    <main id="main-content" className="site-container py-16 sm:py-20">
      <header className="relative">
        {/* Le cercle de la marque se trace tout seul derrière le titre (cf. .snake-ring). */}
        <SnakeRing className="pointer-events-none absolute right-0 -top-12 size-64 text-primary opacity-10 sm:size-80" />
        <div className="relative">
          <span className="text-xs font-semibold uppercase tracking-[.18em] text-primary">Le Cercle</span>
          <h1 className="mt-4 font-display text-5xl sm:text-7xl">{t.nav.recruitment}</h1>
          <BrushUnderline className="mt-3 h-2 w-28 text-primary" />
          <p className="mt-6 max-w-xl text-muted-foreground">{r.intro}</p>
        </div>
      </header>

      <div className="mt-14 grid gap-14 lg:grid-cols-[minmax(0,1fr)_280px] lg:gap-16">
        {sent ? (
          <section aria-live="polite" className="border border-border bg-surface p-6 sm:p-10">
            <motion.div
              aria-hidden="true"
              initial={reduceMotion ? false : { scale: 1.7, opacity: 0, rotate: -12 }}
              animate={{ scale: 1, opacity: 1, rotate: -4 }}
              transition={{ type: "spring", stiffness: 260, damping: 16 }}
              className="hanko"
            >
              <Check className="size-8" strokeWidth={2} />
            </motion.div>
            <h2 ref={successRef} tabIndex={-1} className="mt-8 font-display text-4xl focus-visible:outline-none sm:text-5xl">
              {r.success.title}
            </h2>
            <BrushUnderline className="mt-2 h-2 w-24 text-primary" />
            <p className="mt-6 max-w-md text-muted-foreground">{fill(r.success.text, sent.handle)}</p>
            <Button variant="outline" className="mt-8" onClick={restart}>
              {r.success.again}
            </Button>
          </section>
        ) : (
          <form onSubmit={submit} noValidate className="min-w-0 space-y-14">
            <section>
              <StepHeading index="01" title={r.rolesTitle} hint={r.rolesHint} />
              <RolePicker value={form.role} onChange={(role) => update("role", role)} error={errors.role} />
            </section>

            <section>
              <StepHeading index="02" title={r.aboutTitle} />
              <div className="space-y-6">
                <div className="grid gap-6 sm:grid-cols-2">
                  <Field id="handle" label={r.handle.label} hint={r.handle.hint} error={errors.handle}>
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
                  <Field id="contact" label={r.contact.label} hint={r.contact.hint} error={errors.contact}>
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
                  <label className="flex cursor-pointer items-start gap-3 text-sm">
                    <input
                      id="consent"
                      type="checkbox"
                      checked={form.consent}
                      onChange={(e) => update("consent", e.target.checked)}
                      className="mt-1 size-4 shrink-0 accent-primary"
                      {...describe("consent")}
                    />
                    <span className="text-muted-foreground">{fill(r.consent, RETENTION_MONTHS)}</span>
                  </label>
                  {errors.consent && (
                    <p id="consent-message" role="alert" className="mt-2 text-xs text-primary">
                      {errors.consent}
                    </p>
                  )}
                </div>
              </div>
            </section>

            {formError && (
              <p role="alert" className="border border-primary/60 bg-secondary p-3 text-sm">
                {formError}
              </p>
            )}
            <Button type="submit" size="lg" className="h-11 w-full sm:w-auto" disabled={sending}>
              <Send />
              {sending ? r.sending : r.submit}
            </Button>
          </form>
        )}

        <aside className="lg:sticky lg:top-28 lg:self-start">
          <h2 className="text-xs font-semibold uppercase tracking-[.18em] text-primary">{r.stepsTitle}</h2>
          <ol className="mt-5 space-y-6">
            {r.steps.map((step, index) => (
              <li key={step.title} className="flex gap-4">
                <span className="font-display text-sm text-primary">{String(index + 1).padStart(2, "0")}</span>
                <div className="border-l border-border pl-4">
                  <p className="font-medium">{step.title}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
          <p className="mt-8 border-l-2 border-primary pl-3 text-sm text-muted-foreground">{r.privacy}</p>
        </aside>
      </div>
    </main>
  );
}

/** Titre d'étape du formulaire : même vocabulaire que les sections de l'accueil (numéro, filet, trait de pinceau). */
function StepHeading({ index, title, hint }: { index: string; title: string; hint?: string }) {
  return (
    <div className="mb-6">
      <div className="mb-3 flex items-center gap-4">
        <span className="font-display text-sm text-primary">{index}</span>
        <span className="h-px flex-1 bg-border" />
      </div>
      <h2 className="font-display text-3xl sm:text-4xl">{title}</h2>
      <BrushUnderline className="mt-1 h-2 w-20 text-primary" />
      {hint && <p className="mt-3 text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}
