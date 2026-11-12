import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { BadgeCheck, CalendarClock, Sparkles } from "lucide-react";
import { PageHero } from "@/components/da/PageHero";
import { SectionHead } from "@/components/da/SectionHead";
import { CoachingScene } from "@/components/da/scenes";
import { useI18n } from "@/contexts/AppProviders";
import { ApiError } from "@/data/http";
import { COACH_ROLES, fetchCoachingInfo, fetchCoaches, type CoachRole, type PublicCoach } from "@/data/coaching";
import { useAsync } from "@/hooks/useAsync";
import { usePageMeta } from "@/hooks/usePageMeta";
import { usePageMotion } from "@/hooks/usePageMotion";
import { euros, formatShortDateTime } from "@/lib/coachingTime";
import { initialsOf } from "@/lib/format";
import { NotFound } from "@/pages/NotFound";
import { SafeImage } from "@/components/coaching/SafeImage";

/*
  Liste des coachs (cahier des charges, section 3 et CA-01) : coachs actifs et réservables, par ordre
  alphabétique (aucune mise en avant), filtres poste et langue, prix de départ et prochain créneau.
  Tant que le coaching n'est pas public, l'API répond 404 : la page aussi.
*/

export function CoachCard({ coach }: { coach: PublicCoach }) {
  const { t, locale } = useI18n();
  const l = t.coaching.list;
  return (
    <Link className="co-card reveal" to={`/coaching/${coach.slug}`}>
      <div className="cover">
        {/* Sans bannière : la photo du coach, floutée, sert de fond. */}
        <SafeImage
          src={coach.banner_url}
          loading="lazy"
          fallback={<SafeImage className="blur" src={coach.photo_url} loading="lazy" fallback={null} />}
        />
        <div className="badges-on-cover co-badges">
          {coach.member_badge && (
            <span className="co-badge accent">
              <Sparkles aria-hidden="true" />
              {t.coaching.profile.memberBadge}
            </span>
          )}
        </div>
        <span className="avatar">
          <SafeImage src={coach.photo_url} loading="lazy" fallback={initialsOf(coach.display_name)} />
        </span>
      </div>
      <div className="body">
        <h3>{coach.display_name}</h3>
        {coach.tagline && <p className="tagline">{coach.tagline}</p>}
        <div className="co-tags">
          {coach.roles.map((role) => (
            <span key={role} className="co-tag">
              {t.coaching.roles[role]}
            </span>
          ))}
          {coach.languages.map((lang) => (
            <span key={lang} className="co-tag">
              {t.coaching.languages[lang] ?? lang.toUpperCase()}
            </span>
          ))}
          {coach.verified_references && (
            <span className="co-tag">
              <BadgeCheck aria-hidden="true" className="inline size-3.5 align-[-2px]" /> {t.coaching.profile.verifiedBadge}
            </span>
          )}
        </div>
        <div className="meta">
          <div>
            <small>{l.from}</small>
            <b>{coach.min_price_cents !== null ? euros(coach.min_price_cents, locale) : "-"}</b>
          </div>
          <div className="next">
            <small>{l.nextSlot}</small>
            {coach.next_slot ? (
              <b>
                <CalendarClock aria-hidden="true" className="inline size-3.5 align-[-2px]" /> {formatShortDateTime(coach.next_slot, locale)}
              </b>
            ) : (
              <span>{l.noSlot}</span>
            )}
          </div>
        </div>
      </div>
    </Link>
  );
}

export function Coaching() {
  const { t, locale } = useI18n();
  const l = t.coaching.list;
  usePageMeta(`${t.coaching.nav} - Le Cercle`, t.coaching.hero.lede);
  const { data, error, loading, reload } = useAsync(fetchCoaches, []);
  const info = useAsync(fetchCoachingInfo, []);
  const [role, setRole] = useState<CoachRole | null>(null);
  const [language, setLanguage] = useState<string | null>(null);
  const root = useRef<HTMLElement>(null);
  usePageMotion(root, [data?.length]);

  const languages = useMemo(() => [...new Set((data ?? []).flatMap((c) => c.languages))].sort(), [data]);
  const visible = (data ?? []).filter(
    (coach) => (!role || coach.roles.includes(role)) && (!language || coach.languages.includes(language)),
  );

  if (error instanceof ApiError && error.status === 404) return <NotFound />;

  const commission = info.data ? `${(info.data.commission_bps / 100).toLocaleString(locale === "en" ? "en-GB" : "fr-FR")} %` : "10 %";

  return (
    <main id="main-content" ref={root}>
      <PageHero
        scene={<CoachingScene />}
        breadcrumb={t.coaching.nav}
        eyebrow={t.coaching.hero.eyebrow}
        title={t.coaching.hero.title}
        lede={t.coaching.hero.lede}
      />

      <section className="psec wrap" aria-busy={loading}>
        <SectionHead id="coaches-title" title={l.title}>
          {data && <span className="shead-count">{l.count(visible.length)}</span>}
        </SectionHead>

        {data && data.length > 0 && (
          <div className="co-filters" role="group" aria-label={l.filtersLabel}>
            <div className="co-filter">
              <span id="filter-role">{l.role}</span>
              <div className="chips" role="group" aria-labelledby="filter-role">
                <button type="button" className="chip" aria-pressed={role === null} onClick={() => setRole(null)}>
                  {l.all}
                </button>
                {COACH_ROLES.map((key) => (
                  <button key={key} type="button" className="chip" aria-pressed={role === key} onClick={() => setRole(role === key ? null : key)}>
                    {t.coaching.roles[key]}
                  </button>
                ))}
              </div>
            </div>
            {languages.length > 1 && (
              <div className="co-filter">
                <span id="filter-lang">{l.language}</span>
                <div className="chips" role="group" aria-labelledby="filter-lang">
                  <button type="button" className="chip" aria-pressed={language === null} onClick={() => setLanguage(null)}>
                    {l.all}
                  </button>
                  {languages.map((key) => (
                    <button key={key} type="button" className="chip" aria-pressed={language === key} onClick={() => setLanguage(language === key ? null : key)}>
                      {t.coaching.languages[key] ?? key.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {loading && (
          <div className="co-grid" role="status" aria-label={t.loading}>
            {[0, 1, 2].map((i) => (
              <div key={i} className="co-card skeleton" aria-hidden="true">
                <div className="cover skeleton-block" style={{ margin: 0, height: "auto" }} />
                <div className="body">
                  <span className="sk-line w-1/2" />
                  <span className="sk-line w-3/4" />
                  <span className="sk-line w-1/3" />
                </div>
              </div>
            ))}
          </div>
        )}

        {error && !(error instanceof ApiError && error.status === 404) && (
          <div role="alert" className="notice">
            <p>{l.error}</p>
            <button type="button" className="btn btn-ghost" onClick={reload}>
              {l.retry}
            </button>
          </div>
        )}

        {data && data.length === 0 && <p className="notice">{l.empty}</p>}
        {data && data.length > 0 && visible.length === 0 && (
          <div className="notice">
            <p>{l.emptyFiltered}</p>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setRole(null);
                setLanguage(null);
              }}
            >
              {l.clear}
            </button>
          </div>
        )}

        {visible.length > 0 && (
          <>
            <div className="co-grid">
              {visible.map((coach) => (
                <CoachCard key={coach.slug} coach={coach} />
              ))}
            </div>
            <p className="co-order">{l.order}</p>
          </>
        )}

        <section className="co-how reveal" aria-labelledby="how-title">
          <div>
            <p className="eyebrow">{t.coaching.how.eyebrow}</p>
            <h2 id="how-title" className="display" style={{ fontSize: "clamp(40px,5vw,64px)", margin: "8px 0 0" }}>
              {t.coaching.how.title}
            </h2>
          </div>
          <div>
            <ol className="co-steps">
              {t.coaching.how.steps.map((step) => (
                <li key={step.title}>
                  <b>{step.title}</b>
                  <p>{step.body}</p>
                </li>
              ))}
            </ol>
            <p className="co-fineprint">
              {t.coaching.how.seller(commission)} {info.data && t.coaching.how.refund(info.data.refund_deadline_hours)}{" "}
              <Link to="/cgv-coaching" className="underline">
                {t.coaching.booking.termsLink}
              </Link>
            </p>
          </div>
        </section>
      </section>
    </main>
  );
}
