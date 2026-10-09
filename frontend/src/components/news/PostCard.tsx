import { useState } from "react";
import { Link } from "react-router-dom";
import { Play } from "lucide-react";
import { useI18n } from "@/contexts/AppProviders";
import { RatingBadge } from "@/components/news/StarRating";
import { localizedPost, type PostSource, type PostSummary } from "@/data/posts";
import { formatDate } from "@/lib/format";
import { inkThumb } from "@/lib/inkThumb";
import { MEDIA_SIZES, mediaSrcSet } from "@/lib/mediaSrcSet";


/**
 * Vignette d'un post (kit : `.ncard .thumb`) : l'image de couverture (choix explicite de l'admin), sinon la
 * miniature vidéo résolue automatiquement, sinon une vignette d'encre du kit (inversée en thème sombre).
 */
export function PostThumb({ post, index = 0 }: { post: PostSummary; index?: number }) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  const photo = post.cover_url ?? post.video_thumbnail_url;
  const showPhoto = photo && !failed;
  return (
    <div className="thumb">
      {showPhoto ? (
        <img
          src={photo}
          srcSet={mediaSrcSet(photo)}
          sizes={MEDIA_SIZES.card}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : (
        <img className="ink" src={inkThumb(index)} alt="" loading="lazy" />
      )}
      <SourceBadge source={post.source} />
      {post.format === "video" && (
        <span className="play">
          <Play className="size-4 fill-current" aria-hidden="true" />
          {t.news.video}
        </span>
      )}
    </div>
  );
}

/** Pastille d'origine : « Officiel » (équipe du Cercle) ou « Communauté » (joueur certifié, modéré). */
export function SourceBadge({ source, className }: { source: PostSource; className?: string }) {
  const { t } = useI18n();
  return (
    <span className={`src-pill is-${source}${className ? ` ${className}` : ""}`} title={t.news.badgeHint[source]}>
      {t.news.badge[source]}
    </span>
  );
}

/** Ligne « CATÉGORIE - date » commune aux cartes et à la page de détail. */
export function PostMeta({ post }: { post: PostSummary }) {
  const { t } = useI18n();
  return (
    <div className="flex items-center justify-between gap-3 text-[10px] font-semibold uppercase text-muted-foreground">
      <span>{post.category ?? (post.format === "video" ? t.news.video : t.news.article)}</span>
      {post.published_at && <time dateTime={post.published_at} className="tabular-nums">{formatDate(post.published_at)}</time>}
    </div>
  );
}

/** Carte d'actualité de la DA (`.ncard`) : toute la carte mène à l'article. */
export function PostCard({ post, index = 0 }: { post: PostSummary; index?: number }) {
  const { t, locale } = useI18n();
  const { title, excerpt } = localizedPost(post, locale);
  const category = post.category ?? (post.format === "video" ? t.news.video : t.news.article);
  return (
    <Link className="ncard post" to={`/actualites/${post.slug}`} data-cat={category}>
      <PostThumb post={post} index={index} />
      <div className="body">
        <span className="cat">
          <i aria-hidden="true" />
          {category}
          {post.published_at && (
            <>
              {" · "}
              <time dateTime={post.published_at}>{formatDate(post.published_at)}</time>
            </>
          )}
        </span>
        <h3>{title}</h3>
        {excerpt && <p>{excerpt}</p>}
        <div className="foot">
          {post.author && (
            <small className="by">
              {t.news.by} <b>{post.author}</b>
            </small>
          )}
          <RatingBadge average={post.rating_average} count={post.rating_count} />
        </div>
      </div>
    </Link>
  );
}
