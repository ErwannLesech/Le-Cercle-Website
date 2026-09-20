import { useCallback, useEffect, useState } from "react";
import { BrushUnderline } from "@/components/ink/Ink";
import { PostCard } from "@/components/news/PostCard";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/contexts/AppProviders";
import { listPosts, type PostFormat, type PostSummary } from "@/data/posts";
import { usePageMeta } from "@/hooks/usePageMeta";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 12;
type Filter = "all" | PostFormat;
type Status = "loading" | "ready" | "error";

export function News() {
  const { t } = useI18n();
  usePageMeta(`${t.nav.news} — Le Cercle`, t.news.intro);
  const [filter, setFilter] = useState<Filter>("all");
  const [items, setItems] = useState<PostSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState<Status>("loading");
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const format = filter === "all" ? undefined : filter;

  useEffect(() => {
    let active = true;
    // On garde les éléments précédents affichés (juste atténués) pendant le
    // chargement : les vider tout de suite provoquait un flash de grille vide.
    setRefreshing(true);
    if (status !== "ready") setStatus("loading");
    listPosts({ format, limit: PAGE_SIZE }).then(
      (page) => {
        if (!active) return;
        setItems(page.items);
        setTotal(page.total);
        setStatus("ready");
        setRefreshing(false);
      },
      () => {
        if (!active) return;
        setStatus("error");
        setRefreshing(false);
      },
    );
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [format, attempt]);

  const loadMore = useCallback(async () => {
    setLoadingMore(true);
    try {
      const page = await listPosts({ format, limit: PAGE_SIZE, offset: items.length });
      setItems((current) => [...current, ...page.items]);
      setTotal(page.total);
    } catch {
      setStatus("error");
    } finally {
      setLoadingMore(false);
    }
  }, [format, items.length]);

  const [featured, ...others] = items;

  const filters: { key: Filter; label: string }[] = [
    { key: "all", label: t.news.all },
    { key: "article", label: t.news.articles },
    { key: "video", label: t.news.videos },
  ];

  return (
    <main id="main-content" className="site-container py-16 sm:py-20">
      <header>
        <span className="text-xs font-semibold uppercase tracking-[.18em] text-primary">Le Cercle</span>
        <h1 className="mt-4 font-display text-5xl sm:text-7xl">{t.nav.news}</h1>
        <BrushUnderline className="mt-3 h-2 w-28 text-primary" />
        <p className="mt-6 max-w-xl text-muted-foreground">{t.news.intro}</p>
      </header>

      <div className="mt-10 flex h-8 w-fit rounded-md border border-border p-0.5" role="group" aria-label={t.news.filterLabel}>
        {filters.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            aria-pressed={filter === key}
            className="min-w-16 rounded-sm px-3 text-[11px] font-semibold text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-foreground aria-pressed:text-background"
          >
            {label}
          </button>
        ))}
      </div>

      <div className="mt-8" aria-live="polite" aria-busy={status === "loading" || refreshing}>
        {status === "loading" && (
          <div className="grid gap-4 md:grid-cols-3" role="status" aria-label={t.loading}>
            {[0, 1, 2].map((i) => (
              <div key={i} className="animate-pulse border border-border bg-background p-4">
                <div className="aspect-[16/9] bg-secondary" />
                <div className="mt-5 h-3 w-1/3 bg-secondary" />
                <div className="mt-4 h-6 w-3/4 bg-secondary" />
              </div>
            ))}
          </div>
        )}

        {status === "error" && (
          <div className="border border-border p-8 text-center">
            <p>{t.news.error}</p>
            <Button variant="outline" className="mt-4" onClick={() => setAttempt((n) => n + 1)}>
              {t.news.retry}
            </Button>
          </div>
        )}

        {status === "ready" && items.length === 0 && (
          <p className="border border-border p-10 text-center text-muted-foreground">{t.news.empty}</p>
        )}

        {status === "ready" && featured && (
          <>
            <div
              className={cn(
                "grid gap-4 transition-opacity duration-200 md:grid-cols-3",
                refreshing && "opacity-50",
              )}
            >
              <PostCard post={featured} featured />
              {others.map((post, i) => (
                <PostCard key={post.id} post={post} index={i + 1} />
              ))}
            </div>
            {items.length < total && (
              <div className="mt-8 flex justify-center">
                <Button variant="outline" onClick={loadMore} disabled={loadingMore}>
                  {loadingMore ? t.loading : t.news.loadMore}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
}
