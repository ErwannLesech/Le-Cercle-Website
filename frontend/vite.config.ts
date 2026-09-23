import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import { fileURLToPath } from "node:url";

const srcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "./src");

export default defineConfig({
  plugins: [react(), tailwindcss()],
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
    },
  },
});
