# Référencement (SEO)

Décision développeur du 2026-10-05, à valider avec le client (ajout au DAT) : le site se
cherchait mal sur Google (« le cercle esport » remonte d'autres structures) ; on pose le
socle technique. Aucune dépendance ajoutée, aucun cookie ni traceur (rien à changer dans
`docs/legal.md`).

## Ce qui est en place

| Élément | Où |
|---|---|
| Titre, description, canonical, Open Graph, Twitter Card par défaut + JSON-LD `SportsOrganization` / `WebSite` (présents dès le HTML statique, avant tout JavaScript) | `frontend/index.html` |
| Adresse du site, une seule source | `frontend/src/legal/entity.ts` (`siteUrl`), reportée dans `index.html` à la construction par `vite.config.ts` (`__SITE_URL__`) |
| Titre / description / canonical / Open Graph / `noindex` / JSON-LD par page | `frontend/src/hooks/usePageMeta.ts`, `lib/seo.ts` |
| Données structurées : `SportsTeam` (fiche équipe), `Event` (événement), `NewsArticle` (actualité) | `TeamDetail.tsx`, `EventDetail.tsx`, `NewsDetail.tsx` |
| `noindex` : `/compte`, `/connexion`, `/admin`, page 404, fiche introuvable | pages concernées, `useNoIndex` |
| Plan du site `/sitemap.xml` (pages publiques, équipes visibles, événements et actualités publiés) | `backend/app/services/sitemap.py`, `api/sitemap.py`, route Caddy |
| Vraie réponse 404 pour une adresse qui n'est pas une page du site | `deploy/Caddyfile` (liste des routes de premier niveau à tenir à jour avec `App.tsx`) |
| Image de partage 1200 × 630 | `frontend/public/og-cover.png` |

`SITE_URL` (backend) sert d'adresse de base au sitemap ; à défaut, l'hôte de la requête.
**Ne pas bloquer `/api` ni `/media` dans `robots.txt`** : Google en a besoin pour afficher les
pages (le site est une application React).

## À faire côté Search Console / hors code

1. Soumettre `https://www.le-cercle-esport.fr/sitemap.xml` (Search Console → Sitemaps), puis
   « Inspection de l'URL » sur l'accueil → « Demander une indexation ».
2. Liens entrants (le premier facteur de classement) : bio Discord, Twitch, X, YouTube, Instagram,
   TikTok, Leaguepedia / Liquipedia, partenaires, profils des joueurs.
3. Partout la même forme du nom : « Le Cercle Esport ». Les réseaux de la structure (Discord, X,
   Instagram, TikTok) sont déjà dans `sameAs` du JSON-LD de `index.html`, injectés depuis
   `frontend/src/data/socials.ts` à la construction. Y ajouter Twitch et YouTube quand les comptes
   du Cercle existent (ceux d'Aton, `provisional`, en sont exclus).
4. Vérifier un événement / une fiche équipe dans le test des résultats enrichis de Google.

## Limites connues

- Le site est rendu côté navigateur : Google l'indexe (avec un délai), mais Bing et les aperçus
  de liens (Discord, X) ne voient que le HTML statique de `index.html`, donc le titre et l'image par
  défaut, pas ceux de la page. Remède complet : prérendu des pages publiques (plugin de build,
  nouvelle dépendance - à confirmer avant).
- Les pages `/equipes/<slug>` inexistantes répondent 200 côté serveur (le contenu est chargé
  ensuite) : elles sont marquées `noindex` par le frontend.
- Le nom « Le Cercle » est très générique : compter sur la durée et les liens entrants.
