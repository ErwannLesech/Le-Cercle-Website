import { useState } from "react";
import { Link } from "react-router-dom";
import { Play } from "lucide-react";
import { Enso } from "@/components/ink/Ink";
import { useI18n } from "@/contexts/AppProviders";
import { localizedPost, type PostSummary } from "@/data/posts";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Visuel d'un post : image de couverture (choix explicite de l'admin), sinon
 * miniature vidéo résolue automatiquement, sinon aplat « encre » (cf. .news-visual).
 */
export function PostCover({ post, index = 0, className }: { post: PostSummary; index?: number; className?: string }) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  const isVideo = post.format === "video";
  const image = post.cover_url ?? post.video_thumbnail_url;
  const showImage = image && !failed;
  return (
    <div className={cn("relative aspect-[16/9] overflow-hidden border border-border", className)}>
      {showImage ? (
        <img
          src={image ?? undefined}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
        />
      ) : (
        <div className={`news-visual news-visual-${(index % 3) + 1} relative size-full`}>
          {/* Sans image : le cercle de la marque, en filigrane, plutôt qu'un aplat vide. */}
          <Enso className="absolute left-1/2 top-1/2 size-1/3 -translate-x-1/2 -translate-y-1/2 text-primary/15" />
        </div>
      )}
      {isVideo && !showImage && (
        <span aria-hidden="true" className="absolute inset-0 grid place-items-center text-primary">
          <span className="grid size-12 place-items-center rounded-full border-2 border-primary bg-background/80">
            <Play className="ml-0.5 size-5 fill-current" />
          </span>
        </span>
      )}
      {isVideo && (
        <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 bg-background/90 px-2 py-1 text-[10px] font-semibold uppercase">
          <Play className="size-3 fill-current" />
          {t.news.video}
        </span>
      )}
    </div>
  );
}

/** Ligne « CATÉGORIE — date » commune aux cartes et à la page de détail. */
export function PostMeta({ post }: { post: PostSummary }) {
  const { t } = useI18n();
  return (
    <div className="flex items-center justify-between gap-3 text-[10px] font-semibold uppercase text-muted-foreground">
      <span>{post.category ?? (post.format === "video" ? t.news.video : t.news.article)}</span>
      {post.published_at && <time dateTime={post.published_at} className="tabular-nums">{formatDate(post.published_at)}</time>}
    </div>
  );
}

export function PostCard({ post, index = 0, featured = false }: { post: PostSummary; index?: number; featured?: boolean }) {
  const { t, locale } = useI18n();
  const { title, excerpt } = localizedPost(post, locale);
  return (
    <article
      className={cn(
        "group relative border border-border bg-background p-4",
        featured && "md:col-span-3 md:grid md:grid-cols-[1.35fr_1fr] md:items-center md:gap-8 md:p-6",
      )}
    >
      <PostCover post={post} index={index} />
      <div className={featured ? "mt-5 md:mt-0" : "mt-5"}>
        <PostMeta post={post} />
        <h3 className={cn("mt-3 font-display leading-tight", featured ? "text-3xl sm:text-4xl" : "text-2xl")}>
          {/* Le lien couvre toute la carte (::after) : cible large, un seul lien pour les lecteurs d'écran. */}
          <Link
            to={`/actualites/${post.slug}`}
            className="after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
          >
            {title}
          </Link>
        </h3>
        {excerpt && (
          <p className={cn("mt-3 text-sm leading-relaxed text-muted-foreground", featured ? "line-clamp-4" : "line-clamp-2")}>
            {excerpt}
          </p>
        )}
        {post.author && (
          <p className="mt-4 text-xs text-muted-foreground">
            {t.news.by} <span className="font-medium text-foreground">{post.author}</span>
          </p>
        )}
      </div>
    </article>
  );
}
