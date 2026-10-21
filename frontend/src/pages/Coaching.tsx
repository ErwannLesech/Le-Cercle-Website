import { useMemo, useRef, useState } from "react";
import { Info } from "lucide-react";
import { PageHero } from "@/components/da/PageHero";
import { NewsScene } from "@/components/da/scenes";
import { CoachCard } from "@/components/coaching/CoachCard";
import { useI18n } from "@/contexts/AppProviders";
import { COACH_ROLES, COACH_LANGUAGES, fetchCoaches } from "@/data/coaching";
import { useAsync } from "@/hooks/useAsync";
import { usePageMeta } from "@/hooks/usePageMeta";
import { usePageMotion } from "@/hooks/usePageMotion";

const WEEK_MS = 7 * 24 * 3600 * 1000;

/*
  Liste des coachs (Lot 2, docs/coaching.md). Ordre alphabétique côté API : aucune mise en avant
  payante, dit explicitement dans l'encart « Transparence ». Les filtres sont appliqués ici : la liste
  est courte et la première disponibilité est déjà calculée par l'API.
*/
export function Coaching() {
  const { t } = useI18n();
  const copy = t.coaching;
  usePageMeta(`${t.nav.coaching} - Le Cercle`, copy.metaDescription);
  const { data, error, loading, reload } = useAsync(() => fetchCoaches(), []);
  const [role, setRole] = useState<string | null>(null);
  const [language, setLanguage] = useState("");
  const [soonOnly, setSoonOnly] = useState(false);
  const root = useRef<HTMLElement>(null);
  usePageMotion(root, [data?.length]);

  const coaches = useMemo(() => {
    const now = Date.now();
    return (data ?? []).filter(
      (coach) =>
        (!role || coach.roles.includes(role)) &&
        (!language || coach.languages.includes(language)) &&
        (!soonOnly || (coach.next_slot !== null && new Date(coach.next_slot).getTime() - now < WEEK_MS)),
    );
  }, [data, role, language, soonOnly]);

  return (
    <main id="main-content" ref={root}>
      <PageHero
        scene={<NewsScene />}
        breadcrumb={t.nav.coaching}
        eyebrow={copy.hero.eyebrow}
        title={copy.hero.title}
        lede={copy.hero.lede}
      />

      <section className="psec wrap" aria-busy={loading}>
        <p className="co-banner" role="note">
          <Info aria-hidden="true" size={20} />
          {copy.beta}
        </p>

        <ol className="co-how reveal" aria-label={copy.how.title}>
          {copy.how.steps.map((step) => (
            <li key={step.title}>
              <b>{step.title}</b>
              <p>{step.text}</p>
            </li>
          ))}
        </ol>

        <div className="co-filters" role="group" aria-label={copy.filters.label}>
          <button type="button" className="chip" aria-pressed={role === null} onClick={() => setRole(null)}>
            {copy.filters.allRoles}
          </button>
          {COACH_ROLES.map((key) => (
            <button key={key} type="button" className="chip" aria-pressed={role === key} onClick={() => setRole(key)}>
              {copy.roles[key]}
            </button>
          ))}
          <select
            className="co-select"
            value={language}
            onChange={(event) => setLanguage(event.target.value)}
            aria-label={copy.filters.allLanguages}
          >
            <option value="">{copy.filters.allLanguages}</option>
            {COACH_LANGUAGES.map((key) => (
              <option key={key} value={key}>
                {copy.languages[key]}
              </option>
            ))}
          </select>
          <button type="button" className="chip" aria-pressed={soonOnly} onClick={() => setSoonOnly((value) => !value)}>
            {copy.filters.availableSoon}
          </button>
          {data && (
            <span className="co-count" aria-live="polite">
              {copy.filters.results.replace("%s", String(coaches.length))}
            </span>
          )}
        </div>

        {loading && (
          <div className="co-grid" role="status" aria-label={t.loading}>
            {[0, 1, 2].map((index) => (
              <div key={index} className="co-card" aria-hidden="true">
                <div className="ph" />
                <div className="body">
                  <span className="co-skeleton" style={{ width: "60%" }} />
                  <span className="co-skeleton" style={{ width: "90%" }} />
                </div>
              </div>
            ))}
          </div>
        )}

        {error && (
          <div role="alert" className="notice">
            <p>{copy.error}</p>
            <button type="button" className="btn btn-ghost" onClick={reload}>
              {copy.retry}
            </button>
          </div>
        )}

        {data && coaches.length === 0 && <p className="notice">{copy.empty}</p>}

        {coaches.length > 0 && (
          <div className="co-grid">
            {coaches.map((coach) => (
              <CoachCard key={coach.slug} coach={coach} />
            ))}
          </div>
        )}

        <aside className="co-note reveal" aria-labelledby="co-transparency">
          <h2 id="co-transparency">{copy.transparency.title}</h2>
          <p>{copy.transparency.body}</p>
        </aside>
      </section>
    </main>
  );
}
