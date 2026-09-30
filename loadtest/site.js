// Test de charge du site Le Cercle (k6). Lecture seule : AUCUN POST, donc pas de
// candidature factice, pas de déclenchement d'appel Riot (/refresh*), pas de
// notification Discord/email. Mode d'emploi et lecture des résultats : README.md.
//
//   SCENARIO = smoke | load | stress | spike | soak | breakpoint
//   BASE_URL = https://www.le-cercle-esport.fr
import http from "k6/http";
import { check, group, sleep } from "k6";
import { Trend, Rate } from "k6/metrics";

const BASE = (__ENV.BASE_URL || "https://www.le-cercle-esport.fr").replace(/\/$/, "");
const SCENARIO = __ENV.SCENARIO || "smoke";

// Un visiteur qui arrive sur le site télécharge le SPA puis interroge l'API.
const apiLatency = new Trend("api_latency", true);
const staticLatency = new Trend("static_latency", true);
const apiErrors = new Rate("api_errors");

const SCENARIOS = {
  // Vérifie que le script et le site répondent, sans charge.
  smoke: { executor: "constant-vus", vus: 2, duration: "30s" },
  // Charge attendue au lancement : montée progressive jusqu'à 300 visiteurs simultanés.
  load: {
    executor: "ramping-vus",
    startVUs: 0,
    stages: [
      { duration: "1m", target: 50 },
      { duration: "2m", target: 100 },
      { duration: "2m", target: 200 },
      { duration: "3m", target: 300 },
      { duration: "1m", target: 0 },
    ],
  },
  // Cherche la rupture : paliers de plus en plus hauts.
  stress: {
    executor: "ramping-vus",
    startVUs: 0,
    stages: [
      { duration: "2m", target: 200 },
      { duration: "2m", target: 400 },
      { duration: "2m", target: 600 },
      { duration: "2m", target: 800 },
      { duration: "2m", target: 1000 },
      { duration: "2m", target: 0 },
    ],
  },
  // Annonce sur Discord/Twitch : pic brutal, puis retour au calme.
  spike: {
    executor: "ramping-vus",
    startVUs: 10,
    stages: [
      { duration: "30s", target: 10 },
      { duration: "15s", target: 500 },
      { duration: "2m", target: 500 },
      { duration: "15s", target: 10 },
      { duration: "2m", target: 10 },
    ],
  },
  // Tient-il dans la durée ? (fuite de connexions / mémoire)
  soak: { executor: "constant-vus", vus: 80, duration: "30m" },
  // Débit d'arrivée fixe (req/s de visiteurs), indépendant de la latence : le
  // plus fidèle à la réalité. S'arrête seul dès que le seuil d'échec est franchi.
  breakpoint: {
    executor: "ramping-arrival-rate",
    startRate: 5,
    timeUnit: "1s",
    preAllocatedVUs: 500,
    maxVUs: 3000,
    stages: [{ duration: "15m", target: 300 }],
  },
};

export const options = {
  scenarios: { [SCENARIO]: { exec: "visitor", ...SCENARIOS[SCENARIO] } },
  thresholds: {
    http_req_failed: SCENARIO === "breakpoint" ? [{ threshold: "rate<0.05", abortOnFail: true, delayAbortEval: "30s" }] : ["rate<0.02"],
    api_latency: ["p(95)<800"],
    static_latency: ["p(95)<800"],
    // Seuils « vides » : ils servent seulement à faire apparaître dans le résumé
    // la ventilation des échecs par code (0 = timeout / connexion refusée).
    "http_reqs{status:0}": ["count>=0"],
    "http_reqs{status:429}": ["count>=0"],
    "http_reqs{status:500}": ["count>=0"],
    "http_reqs{status:502}": ["count>=0"],
    "http_reqs{status:503}": ["count>=0"],
    "http_reqs{status:504}": ["count>=0"],
  },
  summaryTrendStats: ["avg", "med", "p(90)", "p(95)", "p(99)", "max"],
  insecureSkipTLSVerify: false,
  noConnectionReuse: false,
};

// Découvre les fichiers du build (js/css hachés) et un identifiant de compte/équipe réels.
export function setup() {
  const home = http.get(`${BASE}/`);
  const assets = [...new Set([...(home.body || "").matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]))];
  const ladder = http.get(`${BASE}/api/ladder`);
  const teams = http.get(`${BASE}/api/teams`);
  let accountIds = [];
  let teamSlugs = [];
  try { accountIds = ladder.json().slice(0, 30).map((a) => a.id); } catch (e) { /* base vide */ }
  try { teamSlugs = teams.json().map((t) => t.slug).filter(Boolean); } catch (e) { /* idem */ }
  console.log(`cible=${BASE} scénario=${SCENARIO} assets=${assets.length} comptes=${accountIds.length} équipes=${teamSlugs.length}`);
  return { assets, accountIds, teamSlugs };
}

function api(path, tag) {
  const res = http.get(`${BASE}${path}`, { tags: { name: tag || path, kind: "api" } });
  apiLatency.add(res.timings.duration);
  const ok = check(res, { [`${tag || path} 200`]: (r) => r.status === 200 });
  apiErrors.add(!ok);
  return res;
}

function pick(list) { return list[Math.floor(Math.random() * list.length)]; }

// Un visiteur réel : pas de requêtes en rafale, il lit la page (think time).
export function visitor(data) {
  const r = Math.random();

  // 1. Page d'accueil (toujours : c'est la porte d'entrée) — HTML + fichiers + appels du Hero.
  group("accueil", () => {
    const page = http.get(`${BASE}/`, { tags: { name: "GET /", kind: "static" } });
    staticLatency.add(page.timings.duration);
    check(page, { "accueil 200": (x) => x.status === 200 });
    // Premier passage = cache froid ; ensuite le navigateur garde les assets (30 % de retours).
    if (Math.random() < 0.7) {
      const batch = data.assets.map((a) => ["GET", `${BASE}${a}`, null, { tags: { name: "GET /assets/*", kind: "static" } }]);
      if (batch.length) http.batch(batch).forEach((x) => staticLatency.add(x.timings.duration));
    }
    http.batch([
      ["GET", `${BASE}/api/events`, null, { tags: { name: "/api/events", kind: "api" } }],
      ["GET", `${BASE}/api/posts`, null, { tags: { name: "/api/posts", kind: "api" } }],
      ["GET", `${BASE}/api/creators`, null, { tags: { name: "/api/creators", kind: "api" } }],
      ["GET", `${BASE}/api/teams`, null, { tags: { name: "/api/teams", kind: "api" } }],
      ["GET", `${BASE}/api/ladder`, null, { tags: { name: "/api/ladder", kind: "api" } }],
      ["GET", `${BASE}/api/partners`, null, { tags: { name: "/api/partners", kind: "api" } }],
    ]).forEach((x) => { apiLatency.add(x.timings.duration); apiErrors.add(x.status !== 200); });
  });
  sleep(3 + Math.random() * 7);

  // 2. Suite de la visite.
  if (r < 0.45) {
    group("classement", () => {
      http.get(`${BASE}/classement`, { tags: { name: "GET /classement (SPA)", kind: "static" } });
      api("/api/ladder");
      api("/api/ladder/teams");
      if (Math.random() < 0.4) api("/api/ladder/live");
      // La page interroge /sync pendant qu'une actualisation est en cours.
      if (Math.random() < 0.3) for (let i = 0; i < 3; i++) { api("/api/ladder/sync"); sleep(2); }
      if (data.accountIds.length && Math.random() < 0.5) api(`/api/ladder/${pick(data.accountIds)}`, "/api/ladder/{id}");
    });
  } else if (r < 0.7) {
    group("equipes", () => {
      http.get(`${BASE}/equipes`, { tags: { name: "GET /equipes (SPA)", kind: "static" } });
      api("/api/teams");
      api("/api/players");
      if (data.teamSlugs.length) api(`/api/teams/${pick(data.teamSlugs)}`, "/api/teams/{slug}");
    });
  } else if (r < 0.85) {
    group("actus-events", () => {
      api("/api/posts");
      api("/api/events");
    });
  } else {
    group("createurs-partenaires", () => {
      api("/api/creators");
      api("/api/partners");
    });
  }
  sleep(2 + Math.random() * 6);
}
