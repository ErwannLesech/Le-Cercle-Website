import { useEffect, useState } from "react";
import { useAuth, useI18n } from "@/contexts/AppProviders";
import { ApiError } from "@/data/http";
import { getLikes, likePost, unlikePost, type Likes } from "@/data/posts";
import { fillTemplate } from "@/lib/format";

/** Texte « 23 likes » / « 1 like », avec le pluriel de la langue active. */
export function useLikeCount() {
  const { t } = useI18n();
  return (count: number) => (count === 1 ? t.news.like.one : fillTemplate(t.news.like.many, count));
}

export type PostLikeState = {
  count: number;
  liked: boolean;
  canLike: boolean;
  busy: boolean;
  /** Dernier retour à afficher (remerciement ou erreur), null sinon. */
  message: { kind: "ok" | "error"; text: string } | null;
  toggle: () => void;
};

/**
 * État des likes d'une actualité. Le compte du lecteur (a-t-il aimé ? en a-t-il le droit ?) vient d'une
 * requête à part ; en attendant, le nombre de la fiche s'affiche déjà. Le clic est optimiste : le cœur
 * réagit tout de suite, puis la réponse du serveur fait foi (retour arrière en cas d'erreur).
 */
export function usePostLike(slug: string | undefined, initialCount: number): PostLikeState {
  const { t } = useI18n();
  const { user, authReady } = useAuth();
  const [likes, setLikes] = useState<Likes | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<PostLikeState["message"]>(null);

  useEffect(() => {
    setLikes(null);
    setMessage(null);
    if (!slug || !authReady) return;
    let active = true;
    getLikes(slug).then(
      (value) => active && setLikes(value),
      () => undefined, // la fiche reste lisible sans le détail du compte
    );
    return () => {
      active = false;
    };
  }, [slug, authReady, user?.id]);

  const current: Likes = likes ?? { count: initialCount, liked: false, can_like: true };

  const toggle = () => {
    if (!slug || !user || !current.can_like || busy) return;
    const previous = current;
    const wasLiked = current.liked;
    setLikes({ ...current, liked: !wasLiked, count: Math.max(0, current.count + (wasLiked ? -1 : 1)) });
    setBusy(true);
    setMessage(null);
    (wasLiked ? unlikePost(slug) : likePost(slug))
      .then((value) => {
        setLikes(value);
        if (!wasLiked) setMessage({ kind: "ok", text: t.news.like.saved });
      })
      .catch((failure: unknown) => {
        setLikes(previous);
        setMessage({ kind: "error", text: failure instanceof ApiError && failure.status === 429 ? t.news.like.tooMany : t.news.like.error });
      })
      .finally(() => setBusy(false));
  };

  return { count: current.count, liked: current.liked, canLike: current.can_like, busy, message, toggle };
}
