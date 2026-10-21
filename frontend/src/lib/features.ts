/*
  Drapeaux de fonctionnalités, lus à la construction (variables VITE_*, cf. .env.example).

  Coaching (Lot 2, docs/coaching.md) : fermé par défaut. À activer ENSEMBLE avec COACHING_ENABLED
  côté backend : sans lui, l'API répond 404 et les pages afficheraient une erreur.
*/
export const COACHING_ENABLED = import.meta.env.VITE_COACHING_ENABLED === "true";
