import { api } from "./http";

export type PostFormat = "article" | "video";

/** Aperçu d'une actualité (listes). Les noms suivent l'API (snake_case). */
export type PostSummary = {
  id: string;
  slug: string;
  title: string;
  format: PostFormat;
  excerpt: string | null;
  category: string | null;
  cover_url: string | null;
  published_at: string | null;
  author: string | null;
};
export type PostDetail = PostSummary & { body: string; video_url: string | null };
export type PostAdmin = PostDetail & { created_at: string; updated_at: string };

/** Contenu envoyé à la création / modification. `published_at` null = brouillon. */
export type PostInput = {
  title: string;
  format: PostFormat;
  excerpt: string | null;
  body: string;
  category: string | null;
  cover_url: string | null;
  video_url: string | null;
  published_at: string | null;
  slug: string | null;
};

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
