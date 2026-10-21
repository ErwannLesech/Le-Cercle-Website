import { Link } from "react-router-dom";
import { useI18n } from "@/contexts/AppProviders";
import { formatPrice, formatTime, localizedCoach, relativeDay, type CoachCard as Coach } from "@/data/coaching";

/** Photo du coach, ou ses initiales à défaut. Décorative : le nom est déjà dans le titre de la carte. */
export function CoachPhoto({ name, url }: { name: string; url: string | null }) {
  return url ? <img src={url} alt="" loading="lazy" /> : <span aria-hidden="true">{name.slice(0, 2).toUpperCase()}</span>;
}

export function CoachBadges({ coach }: { coach: Pick<Coach, "is_cercle_member" | "is_professional" | "verified_references"> }) {
  const { t } = useI18n();
  const copy = t.coaching.card;
  return (
    <div className="co-tags">
      {coach.is_cercle_member && (
        <span className="co-tag is-accent" title={copy.cercleHint}>
          {copy.member}
        </span>
      )}
      {coach.is_professional && (
        <span className="co-tag" title={copy.professionalHint}>
          {copy.professional}
        </span>
      )}
      {coach.verified_references > 0 && (
        <span className="co-tag">{copy.verified.replace("%s", String(coach.verified_references))}</span>
      )}
    </div>
  );
}

export function CoachCard({ coach }: { coach: Coach }) {
  const { t, locale } = useI18n();
  const copy = t.coaching.card;
  const headline = localizedCoach(coach, locale);
  const profile = `/coaching/${coach.slug}`;
  return (
    <article className="co-card">
      <div className="ph">
        <CoachPhoto name={coach.display_name} url={coach.photo_url} />
      </div>
      <div className="body">
        <h3>
          <Link to={profile}>{coach.display_name}</Link>
        </h3>
        {headline && <p className="headline">{headline}</p>}
        <div className="co-tags">
          {coach.roles.map((role) => (
            <span key={role} className="co-tag">
              {t.coaching.roles[role] ?? role}
            </span>
          ))}
          {coach.languages.map((language) => (
            <span key={language} className="co-tag">
              {language.toUpperCase()}
            </span>
          ))}
        </div>
        <CoachBadges coach={coach} />
        <p className={coach.next_slot ? "co-next" : "co-next is-none"}>
          {coach.next_slot
            ? `${copy.nextSlot} : ${relativeDay(coach.next_slot, locale, copy)}, ${formatTime(coach.next_slot, locale)}`
            : copy.noSlot}
        </p>
        <div className="foot">
          <div className="co-price">
            {coach.min_price_cents !== null && (
              <>
                <small>{copy.from}</small>
                {formatPrice(coach.min_price_cents, locale, copy.free)}
              </>
            )}
          </div>
          <Link className="btn btn-ink btn-sm" to={profile}>
            {copy.book}
          </Link>
        </div>
      </div>
    </article>
  );
}
