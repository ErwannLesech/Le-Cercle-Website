import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { PenLine } from "lucide-react";
import { PageHero } from "@/components/da/PageHero";
import { NewsScene } from "@/components/da/scenes";
import { PostCard } from "@/components/news/PostCard";
import { useAuth, useI18n } from "@/contexts/AppProviders";
import { listPosts, type PostFormat, type PostSort, type PostSourceFilter, type PostSummary } from "@/data/posts";
import { usePageMotion } from "@/hooks/usePageMotion";
import { usePageMeta } from "@/hooks/usePageMeta";

const PAGE_SIZE = 12;
type Filter = "all" | PostFormat;
type Status = "loading" | "ready" | "error";

export function News() {
  const { t } = useI18n();
  const { user, authReady } = useAuth();
  usePageMeta(`${t.nav.news} - Le Cercle`, t.news.intro);
  const [filter, setFilter] = useState<Filter>("all");
  const [source, setSource] = useState<PostSourceFilter>("all");
  const [sort, setSort] = useState<PostSort>("recent");
  const [items, setItems] = useState<PostSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState<Status>("loading");
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const format = filter === "all" ? undefined : filter;
  const root = useRef<HTMLElement>(null);
  usePageMotion(root, [status, items.length]);

  useEffect(() => {
    // Les likes du lecteur (cœurs pleins) dépendent de son compte : on attend de le connaître.
    if (!authReady) return;
    let active = true;
    // On garde les éléments précédents affichés (juste atténués) pendant le
    // chargement : les vider tout de suite provoquait un flash de grille vide.
    setRefreshing(true);
    if (status !== "ready") setStatus("loading");
    listPosts({ format, source, sort, limit: PAGE_SIZE }).then(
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
  }, [format, source, sort, attempt, authReady, user?.id]);

  const loadMore = useCallback(async () => {
    setLoadingMore(true);
    try {
      const page = await listPosts({ format, source, sort, limit: PAGE_SIZE, offset: items.length });
      setItems((current) => [...current, ...page.items]);
      setTotal(page.total);
    } catch {
      setStatus("error");
    } finally {
      setLoadingMore(false);
    }
  }, [format, source, sort, items.length]);

  const filters: { key: Filter; label: string }[] = [
    { key: "all", label: t.news.all },
    { key: "article", label: t.news.articles },
    { key: "video", label: t.news.videos },
  ];

  const sources: { key: PostSourceFilter; label: string }[] = [
    { key: "all", label: t.news.sources.all },
    { key: "official", label: t.news.sources.official },
    { key: "community", label: t.news.sources.community },
  ];
  const sorts: { key: PostSort; label: string }[] = [
    { key: "recent", label: t.news.sorts.recent },
    { key: "top", label: t.news.sorts.top },
  ];

  return (
    <main id="main-content" ref={root}>
      <PageHero
        scene={<NewsScene />}
        breadcrumb={t.nav.news}
        eyebrow={t.da.heroes.news.eyebrow}
        title={t.nav.news}
        lede={t.da.heroes.news.lede}
      />

      <section className="psec wrap" aria-label={t.nav.news}>
        <div className="news-bar">
          <div className="filters" role="group" aria-label={t.news.filterLabel}>
            {filters.map(({ key, label }) => (
              <button key={key} type="button" className="chip" aria-pressed={filter === key} onClick={() => setFilter(key)}>
                {label}
              </button>
            ))}
          </div>
          <div className="filters" role="group" aria-label={t.news.sourceLabel}>
            {sources.map(({ key, label }) => (
              <button key={key} type="button" className="chip" aria-pressed={source === key} onClick={() => setSource(key)}>
                {label}
              </button>
            ))}
          </div>
          <div className="filters" role="group" aria-label={t.news.sortLabel}>
            {sorts.map(({ key, label }) => (
              <button key={key} type="button" className="chip" aria-pressed={sort === key} onClick={() => setSort(key)}>
                {label}
              </button>
            ))}
          </div>
          {user?.canContribute && (
            <div className="news-write flex flex-wrap gap-2.5">
              <Link className="btn btn-ghost" to="/contribuer">
                {t.news.mine}
              </Link>
              <Link className="btn btn-ink" to="/contribuer/nouveau">
                <PenLine className="size-4" aria-hidden="true" />
                {t.news.write}
              </Link>
            </div>
          )}
        </div>

        <div aria-live="polite" aria-busy={status === "loading" || refreshing}>
          {status === "loading" && (
            <div className="ngrid" role="status" aria-label={t.loading}>
              {[0, 1, 2].map((i) => (
                <div key={i} className="ncard skeleton" aria-hidden="true">
                  <div className="thumb" />
                  <div className="body">
                    <span className="sk-line w-1/3" />
                    <span className="sk-line h-6 w-3/4" />
                    <span className="sk-line w-full" />
                  </div>
                </div>
              ))}
            </div>
          )}

          {status === "error" && (
            <div className="notice">
              <p>{t.news.error}</p>
              <button type="button" className="btn btn-ghost" onClick={() => setAttempt((n) => n + 1)}>
                {t.news.retry}
              </button>
            </div>
          )}

          {status === "ready" && items.length === 0 && <p className="notice">{t.news.empty}</p>}

          {status === "ready" && items.length > 0 && (
            <>
              <div className="ngrid" data-refreshing={refreshing || undefined}>
                {items.map((post, index) => (
                  <PostCard key={post.id} post={post} index={index} />
                ))}
              </div>
              {items.length < total && (
                <div className="more-row">
                  <button type="button" className="btn btn-ghost" onClick={loadMore} disabled={loadingMore}>
                    {loadingMore ? t.loading : t.news.loadMore}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </main>
  );
}
