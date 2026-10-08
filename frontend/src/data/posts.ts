import type { Locale } from "@/i18n/translations";
import { api } from "./http";

export type PostFormat = "article" | "video";
/** Officielle (équipe) ou communauté (joueur certifié, modérée avant publication). */
export type PostSource = "official" | "community";
/** Cycle de modération d'une actualité de la communauté (les officielles sont toujours « approved »). */
export type ReviewStatus = "draft" | "pending" | "approved" | "rejected";

/** Aperçu d'une actualité (listes). Les noms suivent l'API (snake_case). */
export type PostSummary = {
  id: string;
  slug: string;
  title: string;
  title_en: string | null;
  format: PostFormat;
  excerpt: string | null;
  excerpt_en: string | null;
  category: string | null;
  cover_url: string | null;
  video_thumbnail_url: string | null;
  published_at: string | null;
  author: string | null;
  source: PostSource;
  /** Moyenne des notes (1 à 5, au dixième) ; null tant que personne n'a voté. */
  rating_average: number | null;
  rating_count: number;
};
export type PostDetail = PostSummary & { body: string; body_en: string | null; video_url: string | null };
export type PostAdmin = PostDetail & {
  review_status: ReviewStatus;
  review_note: string | null;
  submitted_at: string | null;
  created_at: string;
  updated_at: string;
};

/** Note d'une actualité : moyenne, votes, et ce que le visiteur connecté en a fait. */
export type Rating = { average: number | null; count: number; mine: number | null; can_rate: boolean };

/** Contenu saisi par un contributeur certifié (ni date ni adresse : la modération s'en charge). */
export type CommunityPostInput = Omit<PostInput, "published_at" | "slug"> & {
  /** true : envoyée à confirmer ; false : brouillon privé. */
  submit: boolean;
};

/** Contenu envoyé à la création / modification. `published_at` null = brouillon. */
export type PostInput = {
  title: string;
  title_en: string | null;
  format: PostFormat;
  excerpt: string | null;
  excerpt_en: string | null;
  body: string;
  body_en: string | null;
  category: string | null;
  cover_url: string | null;
  video_url: string | null;
  published_at: string | null;
  slug: string | null;
};

/**
 * Contenu à afficher selon la langue active : repli sur le FR si la version
 * anglaise est vide (le FR reste obligatoire et fait foi côté backend).
 */
export function localizedPost(post: PostDetail, locale: Locale): { title: string; excerpt: string | null; body: string };
export function localizedPost(post: PostSummary, locale: Locale): { title: string; excerpt: string | null };
export function localizedPost(
  post: PostSummary | PostDetail,
  locale: Locale,
): { title: string; excerpt: string | null; body?: string } {
  const en = locale === "en";
  return {
    title: (en && post.title_en) || post.title,
    excerpt: (en && post.excerpt_en) || post.excerpt,
    ...("body" in post ? { body: (en && post.body_en) || post.body } : {}),
  };
}

// --- Lecture publique ---
export type PostSourceFilter = "all" | PostSource;
export type PostSort = "recent" | "top";

export const listPosts = (
  options: { format?: PostFormat; source?: PostSourceFilter; sort?: PostSort; limit?: number; offset?: number } = {},
) => {
  const params = new URLSearchParams();
  if (options.format) params.set("format", options.format);
  if (options.source && options.source !== "all") params.set("source", options.source);
  if (options.sort && options.sort !== "recent") params.set("sort", options.sort);
  if (options.limit) params.set("limit", String(options.limit));
  if (options.offset) params.set("offset", String(options.offset));
  return api<{ items: PostSummary[]; total: number }>(`/api/posts?${params}`);
};
export const getPost = (slug: string) => api<PostDetail>(`/api/posts/${encodeURIComponent(slug)}`);


// --- Notes (compte connecté) ---
const ratingPath = (slug: string) => `/api/posts/${encodeURIComponent(slug)}/rating`;
export const getRating = (slug: string) => api<Rating>(ratingPath(slug));
export const ratePost = (slug: string, score: number) => api<Rating>(ratingPath(slug), { method: "PUT", json: { score } });
export const unratePost = (slug: string) => api<Rating>(ratingPath(slug), { method: "DELETE" });

// --- Contributeurs certifiés ---
export const listMyPosts = () => api<PostAdmin[]>("/api/community/posts");
export const getMyPost = (id: string) => api<PostAdmin>(`/api/community/posts/${id}`);
export const createMyPost = (input: CommunityPostInput) =>
  api<PostAdmin>("/api/community/posts", { method: "POST", json: input });
export const updateMyPost = (id: string, input: CommunityPostInput) =>
  api<PostAdmin>(`/api/community/posts/${id}`, { method: "PUT", json: input });
export const deleteMyPost = (id: string) => api<void>(`/api/community/posts/${id}`, { method: "DELETE" });

// --- Administration ---
export const adminListPosts = () => api<PostAdmin[]>("/api/admin/posts");
export const adminGetPost = (id: string) => api<PostAdmin>(`/api/admin/posts/${id}`);
export const adminCreatePost = (input: PostInput) => api<PostAdmin>("/api/admin/posts", { method: "POST", json: input });
export const adminUpdatePost = (id: string, input: PostInput) =>
  api<PostAdmin>(`/api/admin/posts/${id}`, { method: "PUT", json: input });
export const adminDeletePost = (id: string) => api<void>(`/api/admin/posts/${id}`, { method: "DELETE" });
/** Modération d'une actualité de la communauté à confirmer. */
export const adminApprovePost = (id: string) => api<PostAdmin>(`/api/admin/posts/${id}/approve`, { method: "POST" });
export const adminRejectPost = (id: string, note: string | null) =>
  api<PostAdmin>(`/api/admin/posts/${id}/reject`, { method: "POST", json: { note } });

/**
 * État d'une actualité : brouillon, programmé (date à venir), publié ; et pour la communauté,
 * « à confirmer » (en attente de la modération) ou « refusé » (renvoyé à l'auteur).
 */
export type PostStatus = "draft" | "scheduled" | "published" | "pending" | "rejected";
export const STATUS_LABEL: Record<PostStatus, string> = {
  draft: "Brouillon",
  scheduled: "Programmé",
  published: "Publié",
  pending: "À confirmer",
  rejected: "Refusé",
};
export function postStatus(
  post: Pick<PostSummary, "published_at"> & { review_status?: ReviewStatus },
  now = Date.now(),
): PostStatus {
  if (post.review_status === "pending" || post.review_status === "rejected") return post.review_status;
  if (!post.published_at) return "draft";
  return new Date(post.published_at).getTime() > now ? "scheduled" : "published";
}
