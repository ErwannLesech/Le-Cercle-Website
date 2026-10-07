import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ExternalLink, PenLine, Play, Trash2 } from "lucide-react";
import { PageHero } from "@/components/da/PageHero";
import { NewsScene } from "@/components/da/scenes";
import { useToast } from "@/components/feedback/Toast";
import { RatingBadge } from "@/components/news/StarRating";
import { useAuth, useI18n } from "@/contexts/AppProviders";
import { deleteMyPost, listMyPosts, type PostAdmin } from "@/data/posts";
import { useAsync } from "@/hooks/useAsync";
import { usePageMeta } from "@/hooks/usePageMeta";
import { usePageMotion } from "@/hooks/usePageMotion";
import { fillTemplate, formatDate } from "@/lib/format";

/**
 * Passage obligé des pages de l'espace contributeur : visiteur → invitation à se connecter, compte sans
 * fiche certifiée → explication, sinon la page. Le droit est de toute façon revérifié par l'API.
 */
export function ContributorGate({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const { user, authReady } = useAuth();
  const c = t.contribute;
  if (!authReady) return <div className="skeleton-block" role="status" aria-label={t.loading} />;
  if (!user)
    return (
      <div className="notice">
        <p>{c.login}</p>
        <Link className="btn btn-ink" to="/connexion?next=%2Fcontribuer">
          {c.loginCta}
        </Link>
      </div>
    );
  if (!user.canContribute)
    return (
      <div className="notice">
        <h2 className="display">{c.locked.title}</h2>
        <p>{c.locked.text}</p>
      </div>
    );
  return <>{children}</>;
}

/** Étapes et règle de conduite, rappelées dans l'éditeur comme dans la liste. */
export function ContributorSteps() {
  const { t } = useI18n();
  const steps = t.contribute.steps;
  return (
    <aside className="contrib-aside" aria-label={steps.title}>
      <h2>{steps.title}</h2>
      <ol className="list-decimal space-y-2 pl-5 text-sm text-[var(--ink-2)]">
        {steps.items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ol>
      <p>{steps.rules}</p>
    </aside>
  );
}

export function Contribute() {
  const { t } = useI18n();
  const c = t.contribute;
  usePageMeta(`${c.listTitle} — Le Cercle`, undefined, { noindex: true });
  const root = useRef<HTMLElement>(null);
  usePageMotion(root);
  return (
    <main id="main-content" ref={root}>
      <PageHero
        scene={<NewsScene />}
        breadcrumb={c.listTitle}
        eyebrow={c.eyebrow}
        title={c.listTitle}
        lede={c.lede}
      />
      <section className="psec wrap" aria-label={c.listTitle}>
        <ContributorGate>
          <MyPosts />
        </ContributorGate>
      </section>
    </main>
  );
}

function MyPosts() {
  const { t } = useI18n();
  const { notify } = useToast();
  const c = t.contribute;
  const { data, error, loading, reload } = useAsync(listMyPosts, []);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const remove = async (post: PostAdmin) => {
    setBusy(true);
    try {
      await deleteMyPost(post.id);
      notify(c.deleted);
      setConfirming(null);
      reload();
    } catch {
      notify(t.news.rating.error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="mine-bar">
        <Link className="btn btn-ghost" to="/actualites">
          {t.news.back}
        </Link>
        <Link className="btn btn-ink" to="/contribuer/nouveau">
          <PenLine className="size-4" aria-hidden="true" />
          {c.new}
        </Link>
      </div>

      <div className="contrib-layout">
        <div aria-live="polite" aria-busy={loading}>
          {loading && !data && <div className="skeleton-block" role="status" aria-label={t.loading} />}
          {error && (
            <div className="notice">
              <p>{c.error}</p>
              <button type="button" className="btn btn-ghost" onClick={reload}>
                {t.news.retry}
              </button>
            </div>
          )}
          {data && data.length === 0 && <p className="notice">{c.empty}</p>}
          {data && data.length > 0 && (
            <ul className="mine-list">
              {data.map((post) => {
                const status = post.review_status;
                const online = status === "approved" && post.published_at;
                return (
                  <li key={post.id} className="mine-item">
                    <div className="min-w-0">
                      <h3>{post.title}</h3>
                      <div className="mine-meta">
                        <span className="state-pill" data-state={status}>
                          {c.statuses[status]}
                        </span>
                        <span>{c.statusHelp[status]}</span>
                        {post.format === "video" && (
                          <span className="inline-flex items-center gap-1">
                            <Play className="size-3 fill-current" aria-hidden="true" />
                            {t.news.video}
                          </span>
                        )}
                        {post.submitted_at && status === "pending" && (
                          <span>{fillTemplate(c.sentOn, formatDate(post.submitted_at))}</span>
                        )}
                        {online && <RatingBadge average={post.rating_average} count={post.rating_count} />}
                      </div>
                    </div>
                    <div className="mine-actions">
                      {confirming === post.id ? (
                        <>
                          <span className="self-center text-sm">{fillTemplate(c.deleteConfirm, post.title)}</span>
                          <button type="button" className="btn btn-ink btn-sm" disabled={busy} onClick={() => void remove(post)}>
                            {c.deleteYes}
                          </button>
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirming(null)}>
                            {c.cancel}
                          </button>
                        </>
                      ) : (
                        <>
                          <Link className="btn btn-ghost btn-sm" to={`/contribuer/${post.id}`}>
                            <PenLine className="size-4" aria-hidden="true" />
                            {c.edit}
                          </Link>
                          {online && (
                            <Link className="btn btn-ghost btn-sm" to={`/actualites/${post.slug}`}>
                              <ExternalLink className="size-4" aria-hidden="true" />
                              {c.view}
                            </Link>
                          )}
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            aria-label={`${c.delete} « ${post.title} »`}
                            onClick={() => setConfirming(post.id)}
                          >
                            <Trash2 className="size-4" aria-hidden="true" />
                            {c.delete}
                          </button>
                        </>
                      )}
                    </div>
                    {status === "rejected" && post.review_note && (
                      <p className="mine-note">
                        <b>{c.reviewNote}</b>
                        {post.review_note}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <ContributorSteps />
      </div>
    </>
  );
}
