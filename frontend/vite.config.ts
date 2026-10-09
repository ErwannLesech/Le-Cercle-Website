import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LEGAL_ENTITY } from "./src/legal/entity";
import { SAME_AS_URLS } from "./src/data/socials";

const srcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "./src");

// L'adresse publique du site (src/legal/entity.ts) est reportée dans `index.html` à la
// construction : balises canonical / Open Graph / JSON-LD présentes dès le HTML statique,
// avant tout JavaScript (c'est ce que lisent les robots d'aperçu), sans la dupliquer à la main.
const siteUrl = LEGAL_ENTITY.siteUrl.replace(/\/$/, "");

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "site-url-in-html",
      transformIndexHtml: (html) =>
        html.replace(/__SITE_URL__/g, siteUrl).replace(/"__SAME_AS__"/g, JSON.stringify(SAME_AS_URLS)),
    },
  ],
  resolve: {
    alias: {
      "@": srcDir,
    },
  },
  server: {
    host: true,
    port: 5173,
    // Bind mount Docker (Windows/macOS) : les événements fichiers natifs n'arrivent pas
    // toujours jusqu'au conteneur, le rechargement à chaud reste alors bloqué sur l'ancien
    // code sans erreur visible. Le scrutage périodique (1 s) est fiable dans tous les cas ;
    // le coût CPU est négligeable pour un serveur de dev.
    watch: {
      usePolling: true,
      interval: 1000,
    },
    // L'API est appelée en /api/... sur la même origine que le site : les cookies
    // de session (HttpOnly) et le retour de la connexion Discord fonctionnent
    // sans configuration CORS. Dans Docker, VITE_API_PROXY_TARGET=http://backend:8000.
    // /media : images envoyées depuis l'administration (cf. backend/app/services/media.py),
    // servies par le même backend. En production, le reverse proxy doit router les deux.
    proxy: {
      "/api": { target: process.env.VITE_API_PROXY_TARGET ?? "http://localhost:8000" },
      "/media": { target: process.env.VITE_API_PROXY_TARGET ?? "http://localhost:8000" },
      // Plan du site (référencement) : en production, c'est Caddy qui l'aiguille vers le backend.
      "/sitemap.xml": { target: process.env.VITE_API_PROXY_TARGET ?? "http://localhost:8000" },
    },
  },
});
