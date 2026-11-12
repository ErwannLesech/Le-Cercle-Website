import { useRef } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, BadgeCheck, ExternalLink, Globe2, Languages, MapPin, Sparkles, Swords, Target, Users } from "lucide-react";
import { BookingPanel } from "@/components/coaching/BookingPanel";
import { CoachingScene } from "@/components/da/scenes";
import { useI18n } from "@/contexts/AppProviders";
import { ApiError } from "@/data/http";
import { fetchCoach, fetchCoachingInfo, type CoachingInfo, type PublicCoach } from "@/data/coaching";
import { useAsync } from "@/hooks/useAsync";
import { usePageMeta } from "@/hooks/usePageMeta";
import { usePageMotion } from "@/hooks/usePageMotion";
import { durationLabel, euros } from "@/lib/coachingTime";
import { initialsOf } from "@/lib/format";
import { NotFound } from "@/pages/NotFound";
import { SafeImage } from "@/components/coaching/SafeImage";
import { cn } from "@/lib/utils";

/*
  Profil d'un coach (cahier des charges, section 8.1) : en-tête (photo, nom, badges), puis deux
  moitiés : la fiche (présentation, faits 2 x 2, parcours vérifié, méthode, offres) et le panneau de
  réservation collé à droite. Sur mobile (8.2) : une seule colonne, bouton « Réserver » en bas.
*/
export function CoachProfile() {
  const { slug = "" } = useParams();
  const { t } = useI18n();
  const coach = useAsync(() => fetchCoach(slug), [slug]);
  const info = useAsync(fetchCoachingInfo, []);
  const root = useRef<HTMLElement>(null);
  usePageMotion(root, [coach.data?.slug]);
  usePageMeta(
    coach.data ? `${coach.data.display_name} - ${t.coaching.nav} - Le Cercle` : `${t.coaching.nav} - Le Cercle`,
    coach.data?.tagline ?? t.coaching.hero.lede,
    { image: coach.data?.photo_url ?? null },
  );

  if (coach.error instanceof ApiError && coach.error.status === 404) return <NotFound />;

  return (
    <main id="main-content" ref={root}>
      {coach.loading && (
        <div className="wrap co-page-pad" role="status" aria-label={t.loading}>
          <div className="skeleton-block" />
          <div className="co-split" style={{ paddingTop: 0 }}>
            <div className="skeleton-block" />
            <div className="skeleton-block" />
          </div>
        </div>
      )}
      {coach.error && !(coach.error instanceof ApiError && coach.error.status === 404) && (
        <div className="wrap co-page-pad">
          <div role="alert" className="notice">
            <p>{t.coaching.profile.error}</p>
            <button type="button" className="btn btn-ghost" onClick={coach.reload}>
              {t.coaching.list.retry}
            </button>
          </div>
        </div>
      )}
      {coach.data && <Profile coach={coach.data} info={info.data} />}
    </main>
  );
}

function Profile({ coach, info }: { coach: PublicCoach; info: CoachingInfo | null }) {
  const { t, locale } = useI18n();
  const p = t.coaching.profile;
  const none = <span className="text-[var(--mid)]">{p.none}</span>;

  return (
    <>
      <header className="co-head">
        <SafeImage className="banner" src={coach.banner_url} fallback={<div className="scene">{<CoachingScene />}</div>} />
        <div className="veil" />
        <div className="wrap in">
          <span className="photo">
            <SafeImage src={coach.photo_url} fallback={initialsOf(coach.display_name)} />
          </span>
          <div className="id">
            <Link to="/coaching" className="co-back">
              <ArrowLeft aria-hidden="true" className="size-4" />
              {p.back}
            </Link>
            <h1>{coach.display_name}</h1>
            {coach.tagline && <p className="tagline">{coach.tagline}</p>}
            <div className="co-badges">
              {coach.member_badge && (
                <span className="co-badge accent">
                  <Sparkles aria-hidden="true" />
                  {p.memberBadge}
                </span>
              )}
              {coach.verified_references && (
                <span className="co-badge gold">
                  <BadgeCheck aria-hidden="true" />
                  {p.verifiedBadge}
                </span>
              )}
            </div>
            {coach.links.length > 0 && (
              <ul className="co-links" aria-label={p.links}>
                {coach.links.map((link) => (
                  <li key={`${link.kind}-${link.url}`}>
                    <a href={link.url} target="_blank" rel="noreferrer noopener">
                      <ExternalLink aria-hidden="true" />
                      {p.linkKinds[link.kind] ?? link.kind}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </header>

      <div className="wrap co-split">
        <article className="co-fiche">
          {coach.bio && (
            <section aria-labelledby="co-about">
              <h2 id="co-about">{p.about}</h2>
              <p className="co-bio">{coach.bio}</p>
            </section>
          )}

          <section aria-labelledby="co-facts">
            <h2 id="co-facts">{p.facts}</h2>
            <dl className="co-facts">
              <div>
                <dt>
                  <Swords aria-hidden="true" />
                  {p.roles}
                </dt>
                <dd>
                  {coach.roles.length ? (
                    <span className="co-tags">
                      {coach.roles.map((role) => (
                        <span key={role} className="co-tag">
                          {t.coaching.roles[role]}
                        </span>
                      ))}
                    </span>
                  ) : (
                    none
                  )}
                </dd>
              </div>
              <div>
                <dt>
                  <Languages aria-hidden="true" />
                  {p.languages}
                </dt>
                <dd>{coach.languages.length ? coach.languages.map((l) => t.coaching.languages[l] ?? l.toUpperCase()).join(", ") : none}</dd>
              </div>
              <div>
                <dt>
                  <Target aria-hidden="true" />
                  {p.specialties}
                </dt>
                <dd>{coach.specialties.length ? coach.specialties.join(", ") : none}</dd>
              </div>
              <div>
                <dt>
                  {coach.location ? <MapPin aria-hidden="true" /> : <Globe2 aria-hidden="true" />}
                  {p.location}
                </dt>
                <dd>{coach.location || none}</dd>
              </div>
              {coach.audience.length > 0 && (
                <div className="wide">
                  <dt>
                    <Users aria-hidden="true" />
                    {p.audience}
                  </dt>
                  <dd>
                    <span className="co-tags">
                      {coach.audience.map((item) => (
                        <span key={item} className="co-tag">
                          {item}
                        </span>
                      ))}
                    </span>
                  </dd>
                </div>
              )}
            </dl>
          </section>

          {(coach.references.length > 0 || coach.players_coached.length > 0) && (
            <div className={cn("co-career-grid", coach.references.length > 0 && coach.players_coached.length > 0 && "two")}>
              {coach.references.length > 0 && (
                <section aria-labelledby="co-career">
                  <h2 id="co-career">
                    {p.career} <small>{p.careerHint}</small>
                  </h2>
                  <ol className="co-career">
                    {coach.references.map((ref) => (
                      <li key={ref.id}>
                        <b>{ref.team_or_org}</b>
                        <div className="sub">{[ref.role, ref.period].filter(Boolean).join(" · ")}</div>
                        {ref.result && <div className="res">{ref.result}</div>}
                        {ref.url && (
                          <a href={ref.url} target="_blank" rel="noreferrer noopener">
                            {new URL(ref.url).hostname}
                          </a>
                        )}
                      </li>
                    ))}
                  </ol>
                </section>
              )}
              {coach.players_coached.length > 0 && (
                <section aria-labelledby="co-players">
                  <h2 id="co-players">{p.players}</h2>
                  <ul className="co-players">
                    {coach.players_coached.map((player) => (
                      <li key={player}>{player}</li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}

          {coach.method_steps.length > 0 && (
            <section aria-labelledby="co-method">
              <h2 id="co-method">{p.method}</h2>
              <ol className="co-method">
                {coach.method_steps.map((step, index) => (
                  <li key={step.id ?? index}>
                    <div>
                      <b>{step.title}</b>
                      {step.body && <p>{step.body}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {coach.offers.length > 0 && (
            <section aria-labelledby="co-offers">
              <h2 id="co-offers">{p.offers}</h2>
              <div className="co-offers">
                {coach.offers.map((offer) => (
                  <div key={offer.id} className="co-offer-line">
                    <div>
                      <b>{offer.title}</b>
                      <div className="co-tags" style={{ marginTop: 6 }}>
                        <span className="co-tag">{durationLabel(offer.duration_minutes, locale)}</span>
                        <span className="co-tag">{t.coaching.sessionTypes[offer.session_type]}</span>
                        {offer.max_participants > 1 && <span className="co-tag">{p.participants(offer.max_participants)}</span>}
                      </div>
                      {offer.description && <p>{offer.description}</p>}
                    </div>
                    <div className="price">
                      {euros(offer.price_cents, locale)}
                      <small>{p.perSession}</small>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </article>

        <BookingPanel coach={coach} info={info} />
      </div>
    </>
  );
}
