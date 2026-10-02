# Refonte graphique « Saison 1 — le sceau rouge »

Intégration du kit d'Aton (`le-cercle-da-kit/`, 2026-10-01) dans le frontend. Branche `feature/refonte-da-saison-1`.
Back-end, API et routes : **inchangés**. Le kit lui-même (prototype, CSS, JS de référence) reste hors du dépôt.

## Ce qui a été fait

| Kit | Intégré dans |
|---|---|
| `css/tokens.css` | `frontend/src/styles/theme.css` (mêmes noms de variables, nouvelles valeurs + `--color-bg-2`, `--color-wash`, `--color-on-ink`, `--paper-rgb`…) |
| `css/le-cercle.css` | `frontend/src/styles/da.css` (classes du prototype conservées ; chaque écart est marqué `[ADAPT]`) |
| `img/*` | `frontend/public/img/` (55 WebP + `logo_lines.json`, ≈ 2,5 Mo) |
| `js/logo-painter.js` | `frontend/src/lib/logoPainter.ts` |
| `js/fiche-adapter.js` | `frontend/src/lib/fiche.ts` (typé sur l'API réelle plutôt que l'objet `FIELDS`) |
| `js/motion.js` | `frontend/src/lib/motion.ts` — **partiel, voir plus bas** |
| Polices | `index.html` : Anton, Shippori Mincho B1, Zen Kaku Gothic New |

Pages refaites (mêmes données, mêmes hooks, même logique) : accueil, actualités, events, équipes, classement, créateurs,
partenaires, recrutement, compte, connexion, en-tête, pied de page. Pages de détail (`/actualites/:slug`, `/events/:slug`,
`/equipes/:slug`) : gabarit et fil d'Ariane de la DA, contenu inchangé. **Administration : non touchée** (elle reprend
simplement les nouveaux jetons de couleur et de police).

### Fiche joueur
Modale centrée globale (`components/fiche/`), pilotée par `?joueur=<pseudo>` : ouverte depuis le podium, les barres, le
tableau, les rosters, le menu du compte ; l'ouvrir ajoute le paramètre, la fermer le retire (le bouton « précédent » ferme
aussi). Un lien partagé (`/classement?joueur=Mage`, ou l'ancien `/equipes/<slug>?joueur=Mage`) rouvre la bonne fiche : le
joueur est retrouvé dans un annuaire (`/api/teams` + `/api/players?without_team=true`, aucun nouvel endpoint). Elle porte
tout ce que portait l'ancienne fiche (phrase signature, moment marquant, arrivée, drapeau, coche « certifié », SoloQ + Flex,
réseaux) et ajoute les champions récents du kit. Aperçu en direct sur la page Compte (même composant).

## En attente de décision : GSAP

La couche d'animation du kit (hero en profondeur au scroll, logo tracé au pinceau animé, tache d'encre entre deux pages,
carpe → dragon, compteurs, apparitions au scroll) demande la dépendance **`gsap`** (`npm i gsap@3.12.5`). Le CLAUDE.md
impose une confirmation explicite pour toute nouvelle dépendance : **elle n'a pas été installée**. Lenis, lui, était déjà
dans `package.json`.

En attendant, le site est complet et utilisable en version « statique » : défilement lissé (Lenis), en-tête qui se masque,
fiche joueur, gong (CSS + WebAudio), thème sombre. Tout est isolé dans **un seul fichier**, `src/lib/motion.ts`, dont l'API
est celle du kit (`initMotion`, `animateHero`, `animatePage`, `animateContent`, `pageTransition`, `onScrollY`,
`lockScroll`). Les pages appellent déjà ces fonctions (`usePageMotion`, `Hero.tsx`) ; elles sont des no-op aujourd'hui.

Pour brancher GSAP une fois validé : `npm i gsap@3.12.5`, porter `le-cercle-da-kit/js/motion.js` dans `motion.ts`
(séparer `animateHero` du `common()` du kit : le contenu est relancé quand les données arrivent, cf.
`hooks/usePageMotion.ts`), passer `ANIMATIONS_READY` à `true` (ajoute `.has-motion` sur `<html>`, qui active la hauteur de
190 vh du hero, le masquage du soulignement avant tracé…), ajouter le `<div class="veil">` et l'interception des liens
pour la tache d'encre. Les sélecteurs que le kit attend (`.reveal`, `.count`, `.podium`, `[data-depth]`, `[data-speed]`,
`#koiRise`, `#tlPath`…) sont déjà dans le DOM.

## Écarts au kit et décisions (à valider avec Aton / le client)

- **Rouge en thème sombre** : `#d9534c` au lieu de `#b3372b` pour les textes (le rouge du kit n'atteint que 3,1:1 sur
  `#111`). Les images d'encre restent rouges (filtre `.ink`). Un seul endroit : `theme.css`.
- **Statut d'équipe** (Active / En formation / Recrute) : aucun champ en base ; **déduit de la composition**
  (5 postes tenus = active, 3-4 = en formation, ≤ 2 = recrute) dans `lib/teamStatus.ts`. Un champ `teams.status`
  facultatif le remplacerait. Même chose pour la couleur d'équipe : elle existe déjà (`teams.color`).
- **« À la une » remplace** l'ancien carrousel du Hero (direct Twitch, événements, actualités) : mêmes sources de
  données, présentation en ticker + onglets.
- **Partenaires sur l'accueil** : absents du prototype ; conservés sous forme d'une bande de logos (la section disparaît
  s'il n'y en a aucun), la page Partenaires garde ses vraies données et gagne le bloc « Associe ta marque au cercle ».
- **Créateurs / Partenaires** : le kit les donne « statiques » (textes entre crochets) ; ce sont les vraies données.
- **Barres du classement** : largeur sur un score absolu (palier + division + LP), pas sur les seuls LP du palier
  (`lib/ladderScore.ts`) ; le LP affiché reste celui de l'API.
- **Menu mobile** : le kit n'a pas de menu latéral — la navigation passe sur une seconde ligne qui défile (< 1060 px).
- **Non repris** : curseur personnalisé du prototype ; réseaux sociaux factices du pied de page (liens `example.com`).
- Correctifs du kit (mode sombre : bandeau, `.teampod`, barres ; marges latérales écrasées par `.sect`/`.psec` ; couches
  d'encre plafonnées à 100 % de largeur) : marqués `[ADAPT]` dans `da.css`.
- Le disclaimer légal Riot reste en pied de page de toutes les pages (contrainte n°2).

## Recette (checklist du kit) — état

Non vérifié ici : Lighthouse (performance ≥ 85, accessibilité ≥ 90), 60 i/s sur portable standard — à mesurer une fois GSAP
branché. Vérifié visuellement (Chrome, données simulées) : clair/sombre, desktop/mobile 390 px, pas de défilement
horizontal, fiche ouverte depuis `?joueur=`, aperçu de fiche du Compte. Reste à confirmer sur le vrai back-end.
