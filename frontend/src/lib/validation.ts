/** Contrôles de saisie de l'administration ; le backend revalide tout (cf. models/validators.py). */

export const isHttpUrl = (value: string) => /^https?:\/\/\S+$/i.test(value.trim());

/** Image envoyée depuis l'admin (cf. data/media.ts) : ce n'est pas une URL http(s). */
export const isMediaPath = (value: string) => /^\/media\/[0-9a-f]{32}\.\w+$/.test(value.trim());

export const isImageUrl = (value: string) => isHttpUrl(value) || isMediaPath(value);

export const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
export const MAX_UPLOAD_MB = 5;
