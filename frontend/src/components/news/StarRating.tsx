import { useState } from "react";
import { Link } from "react-router-dom";
import { Star } from "lucide-react";
import { useAuth, useI18n } from "@/contexts/AppProviders";
import { ApiError } from "@/data/http";
import { ratePost, unratePost, type Rating } from "@/data/posts";
import { useAverageFormat, useRatingCount } from "@/hooks/useRatingFormat";
import { fillTemplate } from "@/lib/format";
import { cn } from "@/lib/utils";

/*
  Notes des actualités, de 1 à 5 étoiles (décision développeur du 2026-10-07, à valider avec le
  client). Trois pièces : `Stars` (étoiles pleines à la fraction près, lecture seule), `RatingBadge`
  (« ★ 4,6 · 23 avis » sur les cartes et en tête d'article) et `PostRating` (le geste de noter,
  en fin d'article). Couleurs : jetons de la DA (--accent, --light), cf. styles/da.css.
*/

const STAR_VALUES = [1, 2, 3, 4, 5] as const;

/** Cinq étoiles remplies à `value / 5` (4,6 → quatre étoiles et demie environ). Purement décoratif. */
export function Stars({ value, className }: { value: number; className?: string }) {
  const percent = (Math.max(0, Math.min(5, value)) / 5) * 100;
  const row = STAR_VALUES.map((n) => <Star key={n} aria-hidden="true" />);
  return (
    <span className={cn("stars", className)} aria-hidden="true">
      <span className="stars-row">{row}</span>
      <span className="stars-row stars-fill" style={{ width: `${percent}%` }}>
        {row}
      </span>
    </span>
  );
}

/** Résumé compact : étoiles + moyenne + nombre d'avis, ou « Pas encore noté ». */
export function RatingBadge({ average, count, className }: { average: number | null; count: number; className?: string }) {
  const { t } = useI18n();
  const formatCount = useRatingCount();
  const formatAverage = useAverageFormat();
  if (average === null || count === 0) {
    return <span className={cn("rating-badge is-empty", className)}>{t.news.rating.none}</span>;
  }
  return (
    <span
      className={cn("rating-badge", className)}
      role="img"
      aria-label={fillTemplate(t.news.rating.aria, formatAverage(average), formatCount(count))}
    >
      <Stars value={average} />
      <b>{formatAverage(average)}</b>
      <span className="rating-count">{formatCount(count)}</span>
    </span>
  );
}

/**
 * Cinq étoiles à cliquer : au survol (ou au focus clavier) elles se remplissent jusqu'à celle visée,
 * un clic enregistre la note. Les étoiles sont des boutons radio : flèches et Tab fonctionnent.
 */
export function StarInput({
  value,
  disabled,
  onRate,
}: {
  value: number | null;
  disabled?: boolean;
  onRate: (score: number) => void;
}) {
  const { t } = useI18n();
  const [preview, setPreview] = useState<number | null>(null);
  const shown = preview ?? value ?? 0;
  return (
    <div className="star-input" role="radiogroup" aria-label={t.news.rating.title} onMouseLeave={() => setPreview(null)}>
      {STAR_VALUES.map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={fillTemplate(t.news.rating.pick, n)}
          disabled={disabled}
          data-on={n <= shown || undefined}
          onMouseEnter={() => setPreview(n)}
          onFocus={() => setPreview(n)}
          onBlur={() => setPreview(null)}
          onClick={() => onRate(n)}
        >
          <Star aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}

/**
 * Bloc « Ton avis » en fin d'article. Un visiteur est invité à se connecter ; l'auteur de l'article
 * ne le note pas ; sinon une note par compte, modifiable ou retirable.
 */
export function PostRating({
  slug,
  rating,
  onChange,
}: {
  slug: string;
  rating: Rating | null;
  onChange: (rating: Rating) => void;
}) {
  const { t } = useI18n();
  const { user, authReady } = useAuth();
  const formatCount = useRatingCount();
  const formatAverage = useAverageFormat();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const r = t.news.rating;

  const run = async (action: () => Promise<Rating>, success: string | null) => {
    setBusy(true);
    setMessage(null);
    try {
      onChange(await action());
      if (success) setMessage({ kind: "ok", text: success });
    } catch (failure) {
      setMessage({ kind: "error", text: failure instanceof ApiError && failure.status === 429 ? r.tooMany : r.error });
    } finally {
      setBusy(false);
    }
  };

  const mine = rating?.mine ?? null;
  const next = `/actualites/${encodeURIComponent(slug)}`;
  return (
    <section className="post-rating" aria-labelledby="post-rating-title">
      <div>
        <h2 id="post-rating-title" className="display">
          {r.title}
        </h2>
        <p className="post-rating-lede">{r.lede}</p>
      </div>
      <div className="post-rating-body">
        {rating && rating.average !== null && rating.count > 0 ? (
          <p className="post-rating-avg">
            <Stars value={rating.average} />
            <b>{formatAverage(rating.average)}</b> / 5 · {formatCount(rating.count)}
          </p>
        ) : (
          rating && <p className="post-rating-avg is-empty">{r.empty}</p>
        )}

        {authReady && !user && (
          <p className="post-rating-note">
            {r.login}{" "}
            <Link className="btn btn-ghost btn-sm" to={`/connexion?next=${encodeURIComponent(next)}`}>
              {r.loginCta}
            </Link>
          </p>
        )}
        {user && rating && !rating.can_rate && <p className="post-rating-note">{r.own}</p>}
        {user && rating?.can_rate && (
          <div className="post-rating-input">
            <StarInput value={mine} disabled={busy} onRate={(score) => void run(() => ratePost(slug, score), r.saved)} />
            {mine !== null && (
              <>
                <span className="post-rating-mine">{fillTemplate(r.yours, mine)}</span>
                <button
                  type="button"
                  className="post-rating-remove"
                  disabled={busy}
                  onClick={() => void run(() => unratePost(slug), null)}
                >
                  {r.remove}
                </button>
              </>
            )}
          </div>
        )}
        <p role="status" className={cn("post-rating-status", message?.kind === "error" && "is-error")}>
          {message?.text}
        </p>
      </div>
    </section>
  );
}
