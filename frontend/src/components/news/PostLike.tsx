import { useState } from "react";
import { Link } from "react-router-dom";
import { Heart } from "lucide-react";
import { useAuth, useI18n } from "@/contexts/AppProviders";
import { useLikeCount, type PostLikeState } from "@/hooks/usePostLike";
import { cn } from "@/lib/utils";

/*
  Likes des actualités. Le site a d'abord proposé des notes de 1 à 5 étoiles ; faute d'engagement elles
  ne disaient rien de représentatif, un like (stocké comme un 5 sur 5, cf. app/services/posts.py) suffit.
  Trois pièces : `LikeBadge` (cœur + nombre, lecture seule, sur les cartes), `LikeButton` (le geste, en
  tête d'article et en grand en fin d'article) et `PostLike` (le bloc d'invitation en fin d'article).
  L'état partagé par les deux boutons est dans `hooks/usePostLike.ts`. Couleurs : jetons de la DA,
  cf. styles/da.css.
*/

/**
 * Cœur + nombre de likes, sans geste. Le cœur n'est plein que si le lecteur a aimé ; sinon il reste
 * vide, le nombre s'affiche quand même. Rien tant que personne n'a aimé.
 */
export function LikeBadge({ count, liked = false, className }: { count: number; liked?: boolean; className?: string }) {
  const formatCount = useLikeCount();
  if (count <= 0) return null;
  return (
    <span className={cn("like-badge", liked && "is-liked", className)} role="img" aria-label={formatCount(count)}>
      <Heart aria-hidden="true" />
      <span className="like-count">{count}</span>
    </span>
  );
}

/**
 * Le bouton « J'aime ». Un visiteur est mené à la connexion (lien), l'auteur de l'article ne peut pas
 * l'aimer (bouton grisé). `size="sm"` (tête d'article) : un cœur vide qui se remplit au clic, suivi du
 * nombre. `size="lg"` (bloc de fin d'article) : le libellé « J'aime » en plus.
 */
export function LikeButton({
  like,
  slug,
  size = "sm",
  className,
}: {
  like: PostLikeState;
  slug: string;
  size?: "sm" | "lg";
  className?: string;
}) {
  const { t } = useI18n();
  const { user, authReady } = useAuth();
  const formatCount = useLikeCount();
  // Le petit sursaut du cœur n'a lieu qu'après un clic, pas quand l'article s'ouvre déjà aimé.
  const [pop, setPop] = useState(false);
  const l = t.news.like;
  const classes = cn("like-btn", size === "lg" && "is-lg", pop && "is-pop", className);
  const hint = like.canLike ? (like.liked ? l.unlikeHint : l.likeHint) : l.own;
  const content = (
    <>
      <Heart aria-hidden="true" />
      {size === "lg" && <span>{like.liked ? l.liked : l.action}</span>}
      <span className="like-count">{like.count}</span>
    </>
  );

  if (authReady && !user) {
    const next = `/actualites/${encodeURIComponent(slug)}`;
    return (
      <Link className={classes} to={`/connexion?next=${encodeURIComponent(next)}`} title={l.login} aria-label={`${l.login} (${formatCount(like.count)})`}>
        {content}
      </Link>
    );
  }
  return (
    <button
      type="button"
      className={classes}
      aria-pressed={like.liked}
      disabled={!like.canLike}
      title={hint}
      aria-label={size === "sm" ? `${hint} (${formatCount(like.count)})` : undefined}
      onClick={() => {
        setPop(!like.liked);
        like.toggle();
      }}
    >
      {content}
    </button>
  );
}

/**
 * Bloc d'invitation en fin d'article (ancre `#like`, cible du bouton « Liker l'article » de l'annonce
 * Discord). Un visiteur est invité à se connecter ; l'auteur ne se like pas lui-même.
 */
export function PostLike({ slug, like }: { slug: string; like: PostLikeState }) {
  const { t } = useI18n();
  const { user, authReady } = useAuth();
  const l = t.news.like;
  const next = `/actualites/${encodeURIComponent(slug)}`;
  return (
    <section id="like" className="post-like" aria-labelledby="post-like-title">
      <div className="post-like-text">
        <h2 id="post-like-title" className="display">
          {l.title}
        </h2>
        <p>{authReady && user && !like.canLike ? l.own : like.liked ? l.thanks : l.lede}</p>
        {authReady && !user && (
          <p className="post-like-login">
            <Link to={`/connexion?next=${encodeURIComponent(next)}`}>{l.login}</Link>
          </p>
        )}
      </div>
      <LikeButton like={like} slug={slug} size="lg" />
      <p role="status" className={cn("post-like-status", like.message?.kind === "error" && "is-error")}>
        {like.message?.text}
      </p>
    </section>
  );
}
