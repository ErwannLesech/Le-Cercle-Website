import { ApiError } from "./http";

/** Envoie un fichier image vers l'administration et renvoie son adresse publique (`/media/…`). */
export async function uploadMedia(file: File): Promise<{ url: string }> {
  const body = new FormData();
  body.append("file", file);
  const response = await fetch("/api/admin/media", { method: "POST", credentials: "same-origin", body });
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = (data as { detail?: unknown } | null)?.detail;
    throw new ApiError(response.status, typeof detail === "string" ? detail : `Erreur ${response.status}`);
  }
  return data as { url: string };
}
