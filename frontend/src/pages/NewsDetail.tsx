import { Link, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { BrushUnderline } from "@/components/ink/Ink";
import { PostMeta } from "@/components/news/PostCard";
import { RichText } from "@/components/news/RichText";
import { VideoEmbed } from "@/components/news/VideoEmbed";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/contexts/AppProviders";
import { ApiError } from "@/data/http";
import { getPost, localizedPost } from "@/data/posts";
import { useAsync } from "@/hooks/useAsync";
import { usePageMeta } from "@/hooks/usePageMeta";

export function NewsDetail() {
  const { t, locale } = useI18n();
  const { slug = "" } = useParams();
  const { data: post, error, loading, reload } = useAsync(() => getPost(slug), [slug]);
  const content = post ? localizedPost(post, locale) : null;
  usePageMeta(content ? `${content.title} — Le Cercle` : `${t.nav.news} — Le Cercle`, content?.excerpt ?? undefined);

  const notFound = error instanceof ApiError && error.status === 404;
  return (
    <main id="main-content" className="site-container py-12 sm:py-16">
      <Button asChild variant="ghost" size="sm" className="-ml-3">
        <Link to="/actualites">
          <ArrowLeft />
          {t.news.back}
        </Link>
      </Button>

      {loading && (
        <div className="mx-auto mt-8 max-w-3xl animate-pulse" role="status" aria-label={t.loading}>
          <div className="h-3 w-1/4 bg-secondary" />
          <div className="mt-6 h-12 w-3/4 bg-secondary" />
          <div className="mt-8 aspect-video bg-secondary" />
        </div>
      )}

      {error && (
        <div className="mx-auto mt-8 max-w-3xl border border-border p-8 text-center">
          <p>{notFound ? t.news.notFound : t.news.error}</p>
          {!notFound && (
            <Button variant="outline" className="mt-4" onClick={reload}>
              {t.news.retry}
            </Button>
          )}
        </div>
      )}

      {post && content && (
        <article className="mx-auto mt-8 max-w-3xl">
          <PostMeta post={post} />
          <h1 className="mt-4 font-display text-4xl leading-tight sm:text-6xl">{content.title}</h1>
          <BrushUnderline className="mt-3 h-2 w-24 text-primary" />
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
        </article>
      )}
    </main>
  );
}
