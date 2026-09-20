import type { Locale } from "@/i18n/translations";
import { api } from "./http";

export type PostFormat = "article" | "video";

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
};
export type PostDetail = PostSummary & { body: string; body_en: string | null; video_url: string | null };
export type PostAdmin = PostDetail & { created_at: string; updated_at: string };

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
export const listPosts = (options: { format?: PostFormat; limit?: number; offset?: number } = {}) => {
  const params = new URLSearchParams();
  if (options.format) params.set("format", options.format);
  if (options.limit) params.set("limit", String(options.limit));
  if (options.offset) params.set("offset", String(options.offset));
  return api<{ items: PostSummary[]; total: number }>(`/api/posts?${params}`);
};
export const getPost = (slug: string) => api<PostDetail>(`/api/posts/${encodeURIComponent(slug)}`);

// --- Administration ---
export const adminListPosts = () => api<PostAdmin[]>("/api/admin/posts");
export const adminGetPost = (id: string) => api<PostAdmin>(`/api/admin/posts/${id}`);
export const adminCreatePost = (input: PostInput) => api<PostAdmin>("/api/admin/posts", { method: "POST", json: input });
export const adminUpdatePost = (id: string, input: PostInput) =>
  api<PostAdmin>(`/api/admin/posts/${id}`, { method: "PUT", json: input });
export const adminDeletePost = (id: string) => api<void>(`/api/admin/posts/${id}`, { method: "DELETE" });

/** Brouillon, programmé (date à venir) ou publié. */
export type PostStatus = "draft" | "scheduled" | "published";
export const STATUS_LABEL: Record<PostStatus, string> = {
  draft: "Brouillon",
  scheduled: "Programmé",
  published: "Publié",
};
export function postStatus(post: Pick<PostSummary, "published_at">, now = Date.now()): PostStatus {
  if (!post.published_at) return "draft";
  return new Date(post.published_at).getTime() > now ? "scheduled" : "published";
}
