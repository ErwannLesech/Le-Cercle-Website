import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { PostMeta, SourceBadge } from "@/components/news/PostCard";
import { RichText } from "@/components/news/RichText";
import { PostRating, RatingBadge } from "@/components/news/StarRating";
import { VideoEmbed } from "@/components/news/VideoEmbed";
import { useAuth, useI18n } from "@/contexts/AppProviders";
import { ApiError } from "@/data/http";
import { getPost, getRating, localizedPost, type Rating } from "@/data/posts";
import { useAsync } from "@/hooks/useAsync";
import { usePageMeta, useNoIndex } from "@/hooks/usePageMeta";
import { MEDIA_SIZES, mediaSrcSet } from "@/lib/mediaSrcSet";
import { ORGANIZATION_ID, SITE_NAME, SITE_URL, absoluteUrl, clip } from "@/lib/seo";

export function NewsDetail() {
  const { t, locale } = useI18n();
  const { slug = "" } = useParams();
  const { data: post, error, loading, reload } = useAsync(() => getPost(slug), [slug]);
  const { user, authReady } = useAuth();
  // La note vient d'une requête à part : elle dépend du compte connecté (sa note, droit de noter).
  const [rating, setRating] = useState<Rating | null>(null);
  useEffect(() => {
    setRating(null);
    if (!post || !authReady) return;
    let active = true;
    getRating(post.slug).then(
      (value) => active && setRating(value),
      () => undefined, // la fiche reste lisible sans la note
    );
    return () => {
      active = false;
    };
  }, [post?.slug, authReady, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Le lien « Donner mon avis » de l'annonce Discord arrive sur `#avis` : le bloc n'existe qu'une
  // fois l'article chargé, le navigateur ne sait donc pas y défiler tout seul.
  const { hash } = useLocation();
  useEffect(() => {
    if (post && hash === "#avis") document.getElementById("avis")?.scrollIntoView({ block: "center" });
  }, [post?.slug, hash]); // eslint-disable-line react-hooks/exhaustive-deps
  const content = post ? localizedPost(post, locale) : null;
  const notFound = error instanceof ApiError && error.status === 404;
  const cover = post?.cover_url ?? post?.video_thumbnail_url ?? null;
  usePageMeta(
    content ? `${content.title} - Le Cercle` : `${t.nav.news} - Le Cercle`,
    clip(content?.excerpt),
    {
      type: "article",
      image: cover,
      jsonLd:
        post && content
          ? {
              "@context": "https://schema.org",
              "@type": "NewsArticle",
              headline: content.title,
              description: clip(content.excerpt),
              image: cover ? [absoluteUrl(cover)] : undefined,
              datePublished: post.published_at ?? undefined,
              author: post.author ? { "@type": "Person", name: post.author } : { "@type": "Organization", name: SITE_NAME },
              publisher: { "@id": ORGANIZATION_ID },
              mainEntityOfPage: `${SITE_URL}/actualites/${post.slug}`,
            }
          : null,
    },
  );
  useNoIndex(notFound);
  return (
    <main id="main-content" className="detail wrap">
      <nav className="crumb" aria-label={t.da.breadcrumb}>
        <Link to="/">{t.nav.home}</Link> / <Link to="/actualites">{t.nav.news}</Link>
        {content && ` / ${content.title}`}
      </nav>

      {loading && (
        <div className="mx-auto mt-8 max-w-[60rem] animate-pulse" role="status" aria-label={t.loading}>
          <div className="h-3 w-1/4 bg-secondary" />
          <div className="mt-6 h-12 w-3/4 bg-secondary" />
          <div className="mt-8 aspect-video bg-secondary" />
        </div>
      )}

      {error && (
        <div className="mx-auto mt-8 max-w-[60rem] border border-border p-8 text-center">
          <p>{notFound ? t.news.notFound : t.news.error}</p>
          {!notFound && (
            <button type="button" className="btn btn-ghost mt-4" onClick={reload}>
              {t.news.retry}
            </button>
          )}
        </div>
      )}

      {post && content && (
        <article className="mx-auto mt-8 max-w-[60rem]">
          <PostMeta post={post} />
          <div className="detail-badges">
            <SourceBadge source={post.source} />
            <RatingBadge average={rating ? rating.average : post.rating_average} count={rating ? rating.count : post.rating_count} />
          </div>
          <h1 className="mt-4 font-display text-4xl leading-tight sm:text-6xl">{content.title}</h1>
          <img className="uline detail-uline ink" src="/img/underline.webp" alt="" />
          {content.excerpt && <p className="mt-6 text-lg leading-relaxed text-muted-foreground">{content.excerpt}</p>}
          {post.author && (
            <p className="mt-4 text-sm text-muted-foreground">
              {t.news.by} <span className="font-medium text-foreground">{post.author}</span>
            </p>
          )}

          {post.format === "video" && post.video_url ? (
            <div className="mt-8">
              <VideoEmbed url={post.video_url} title={content.title} thumbnailUrl={post.video_thumbnail_url} />
            </div>
          ) : (
            post.cover_url && (
              <img
                src={post.cover_url}
                srcSet={mediaSrcSet(post.cover_url)}
                sizes={MEDIA_SIZES.wide}
                alt=""
                referrerPolicy="no-referrer"
                className="mt-8 aspect-[16/9] w-full border border-border object-cover"
              />
            )
          )}

          {content.body && (
            <div className="mt-10">
              <RichText source={content.body} />
            </div>
          )}

          <PostRating slug={post.slug} rating={rating} onChange={setRating} />
        </article>
      )}
    </main>
  );
}
