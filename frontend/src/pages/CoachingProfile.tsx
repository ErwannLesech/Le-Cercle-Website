import { useRef } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, ExternalLink, Video } from "lucide-react";
import { BookingPanel } from "@/components/coaching/BookingPanel";
import { CoachBadges, CoachPhoto } from "@/components/coaching/CoachCard";
import { useI18n } from "@/contexts/AppProviders";
import {
  fetchCoach,
  formatDuration,
  formatPrice,
  localizedBio,
  localizedCoach,
  localizedOffer,
} from "@/data/coaching";
import { ApiError } from "@/data/http";
import { useAsync } from "@/hooks/useAsync";
import { usePageMeta } from "@/hooks/usePageMeta";
import { usePageMotion } from "@/hooks/usePageMotion";
import { NotFound } from "@/pages/NotFound";

/*
  Profil d'un coach : présentation, palmarès en frise (les références contrôlées par Le Cercle sont
  marquées), offres, et le panneau de réservation à droite (sous le contenu sur mobile).
*/
export function CoachingProfile() {
  const { slug = "" } = useParams();
  const [search] = useSearchParams();
  const { t, locale } = useI18n();
  const copy = t.coaching;
  const { data: coach, error, loading } = useAsync(() => fetchCoach(slug), [slug]);
  usePageMeta(
    coach ? `${coach.display_name} - ${t.nav.coaching} - Le Cercle` : `${t.nav.coaching} - Le Cercle`,
    coach ? (localizedCoach(coach, locale) ?? undefined) : undefined,
    { image: coach?.photo_url ?? null },
  );
  const root = useRef<HTMLElement>(null);
  usePageMotion(root, [coach?.slug]);

  if (error instanceof ApiError && error.status === 404) return <NotFound />;
  if (loading)
    return (
      <main id="main-content" className="wrap psec" role="status" aria-label={t.loading}>
        <span className="co-skeleton" style={{ display: "block", width: "40%", height: 40 }} />
      </main>
    );
  if (error || !coach)
    return (
      <main id="main-content" className="wrap psec">
        <p className="notice" role="alert">
          {copy.error}
        </p>
      </main>
    );

  const headline = localizedCoach(coach, locale);
  const bio = localizedBio(coach, locale);
  return (
    <main id="main-content" ref={root}>
      <div className="co-profile-head">
        <div
          className="cover"
          role="presentation"
          style={coach.banner_url ? { backgroundImage: `url(${coach.banner_url})` } : undefined}
        />
        <div className="wrap in">
          <div className="co-avatar">
            <CoachPhoto name={coach.display_name} url={coach.photo_url} />
          </div>
          <div style={{ minWidth: 0 }}>
            <Link to="/coaching" className="chip-link" style={{ fontSize: 14, fontWeight: 700 }}>
              <ArrowLeft size={16} aria-hidden="true" /> {copy.profile.back}
            </Link>
            <h1>{coach.display_name}</h1>
            {headline && <p className="headline">{headline}</p>}
            <CoachBadges coach={coach} />
          </div>
        </div>
      </div>

      <div className="wrap co-layout">
        <div className="co-main">
          {bio && (
            <section aria-labelledby="co-about">
              <h2 id="co-about">{copy.profile.about}</h2>
              <p className="co-bio">{bio}</p>
              {coach.intro_video_url && (
                <p style={{ marginTop: 14 }}>
                  <a className="chip-link" href={coach.intro_video_url} target="_blank" rel="noopener noreferrer">
                    <Video size={18} aria-hidden="true" /> {copy.profile.video} <ExternalLink size={14} aria-hidden="true" />
                  </a>
                </p>
              )}
            </section>
          )}

          <dl className="co-facts">
            {coach.roles.length > 0 && (
              <div>
                <dt>{copy.profile.rolesCoached}</dt>
                <dd>{coach.roles.map((role) => copy.roles[role] ?? role).join(", ")}</dd>
              </div>
            )}
            {coach.languages.length > 0 && (
              <div>
                <dt>{copy.profile.spoken}</dt>
                <dd>{coach.languages.map((language) => copy.languages[language] ?? language).join(", ")}</dd>
              </div>
            )}
            {coach.specialties.length > 0 && (
              <div>
                <dt>{copy.profile.specialties}</dt>
                <dd>{coach.specialties.join(", ")}</dd>
              </div>
            )}
            {coach.legal_name && (
              <div>
                <dt>{copy.profile.identity}</dt>
                <dd>{coach.legal_name}</dd>
              </div>
            )}
          </dl>

          {coach.references.length > 0 && (
            <section aria-labelledby="co-palmares">
              <h2 id="co-palmares">{copy.profile.palmares}</h2>
              <ul className="co-timeline">
                {coach.references.map((reference) => (
                  <li key={reference.id} className={reference.verified ? "is-verified" : undefined}>
                    <span className="kind">{copy.profile.kinds[reference.kind] ?? reference.kind}</span>
                    <b>
                      {reference.url ? (
                        <a href={reference.url} target="_blank" rel="noopener noreferrer">
                          {reference.title}
                        </a>
                      ) : (
                        reference.title
                      )}
                    </b>
                    <span className="meta">
                      {[reference.organisation, reference.placement, reference.year].filter(Boolean).join(" · ")}
                    </span>
                    <span className={reference.verified ? "ok" : "meta"} style={{ display: "block" }}>
                      {reference.verified ? copy.profile.verified : copy.profile.unverified}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section aria-labelledby="co-offers">
            <h2 id="co-offers">{copy.profile.offers}</h2>
            <ul className="co-list" style={{ marginBottom: 0 }}>
              {coach.offers.map((offer) => {
                const text = localizedOffer(offer, locale);
                return (
                  <li key={offer.id} className="co-booking" style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
                    <div>
                      <h3>{text.title}</h3>
                      <p className="meta">
                        {formatDuration(offer.duration_minutes)}
                        {offer.series_size > 1 &&
                          ` · ${copy.profile.series
                            .replace("%s", String(offer.series_size))
                            .replace("%s", String(offer.series_interval_days))}`}
                      </p>
                      {text.description && <p style={{ margin: "8px 0 0" }}>{text.description}</p>}
                    </div>
                    <span className="co-price">{formatPrice(offer.price_cents, locale, copy.card.free)}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>

        <BookingPanel coach={coach} initialOfferId={search.get("offre")} />
      </div>
    </main>
  );
}
