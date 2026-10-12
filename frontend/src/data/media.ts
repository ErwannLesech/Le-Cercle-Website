import { ApiError } from "./http";

async function upload(endpoint: string, file: File): Promise<{ url: string }> {
  const body = new FormData();
  body.append("file", file);
  const response = await fetch(endpoint, { method: "POST", credentials: "same-origin", body });
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = (data as { detail?: unknown } | null)?.detail;
    throw new ApiError(response.status, typeof detail === "string" ? detail : `Erreur ${response.status}`);
  }
  return data as { url: string };
}

/** Envoie un fichier image vers l'administration et renvoie son adresse publique (`/media/…`). */
export const uploadMedia = (file: File) => upload("/api/admin/media", file);

/** Envoie un document PDF (règlement d'une compétition) et renvoie son adresse publique (`/media/….pdf`). */
export const uploadDocument = (file: File) => upload("/api/admin/media/document", file);

/** Idem pour la couverture d'une actualité de la communauté (contributeur certifié, import plafonné). */
export const uploadCommunityMedia = (file: File) => upload("/api/community/media", file);
