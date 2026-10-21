/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** « true » ouvre le coaching (Lot 2) : à activer avec COACHING_ENABLED côté backend. */
  readonly VITE_COACHING_ENABLED?: string;
}
