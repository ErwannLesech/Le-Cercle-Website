import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { PostCover, PostMeta } from "@/components/news/PostCard";
import { useI18n } from "@/contexts/AppProviders";
import { HOME_COPY, pick } from "@/data/about";
import { listPosts, localizedPost } from "@/data/posts";
import { useAsync } from "@/hooks/useAsync";

/**
 * Bandeau au pied du Hero : la dernière actualité publiée, visible dès l'arrivée sans
 * défiler. Aucun article (ou API injoignable) : le bandeau disparaît.
 */
export function LatestNews() {
  const { locale } = useI18n();
  const { data } = useAsync(() => listPosts({ limit: 1 }), []);
  const post = data?.items[0];
  if (!post) return null;
  const { title } = localizedPost(post, locale);
  return (
    <div className="relative z-10 border-t border-border bg-background/70 backdrop-blur-sm">
      <div className="site-container">
        <Link
          to={`/actualites/${post.slug}`}
          className="group flex items-center gap-4 py-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:gap-6"
        >
          <PostCover post={post} className="hidden w-28 shrink-0 sm:block" />
          <div className="min-w-0 flex-1">
            <span className="mb-1 inline-block text-[10px] font-semibold uppercase tracking-[.18em] text-primary">
              {pick(HOME_COPY.latestNews, locale)}
            </span>
            <p className="truncate font-display text-xl leading-tight group-hover:text-primary sm:text-2xl">{title}</p>
            <div className="mt-1 max-w-xs">
              <PostMeta post={post} />
            </div>
          </div>
          <ArrowUpRight className="size-5 shrink-0 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary" />
        </Link>
      </div>
    </div>
  );
}
