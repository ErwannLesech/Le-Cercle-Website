# Refonte graphique « Saison 1 - le sceau rouge »

Intégration du kit d'Aton (`le-cercle-da-kit/`, 2026-10-01) dans le frontend. Branche `feature/refonte-da-saison-1`.
Back-end, API et routes : **inchangés**. Le kit lui-même (prototype, CSS, JS de référence) reste hors du dépôt.

## Ce qui a été fait

| Kit | Intégré dans |
|---|---|
| `css/tokens.css` | `frontend/src/styles/theme.css` (mêmes noms de variables, nouvelles valeurs + `--color-bg-2`, `--color-wash`, `--color-on-ink`, `--paper-rgb`…) |
| `css/le-cercle.css` | `frontend/src/styles/da.css` (classes du prototype conservées ; chaque écart est marqué `[ADAPT]`) |
| `img/*` | `frontend/public/img/` (58 WebP + `logo_lines.json`, ≈ 2,5 Mo ; `h_cranes.webp` y est découpée en quatre fichiers) |
| `js/logo-painter.js` | `frontend/src/lib/logoPainter.ts` |
| `js/fiche-adapter.js` | `frontend/src/lib/fiche.ts` (typé sur l'API réelle plutôt que l'objet `FIELDS`) |
| `js/motion.js` | `frontend/src/lib/motion.ts` (GSAP, voir « Animations ») |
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

## Animations (GSAP)

`gsap@3.12.5` a été ajouté le 2026-10-02 sur validation d'Erwann (Lenis était déjà une dépendance). Tout est dans **un seul
fichier**, `src/lib/motion.ts`, que seuls les hooks et quelques composants appellent (aucune page n'importe GSAP) :

| Fonction | Rôle | Appelée par |
|---|---|---|
| `initMotion()` | Lenis branché sur le ticker GSAP + ScrollTrigger, classes `.has-motion` / `.low` sur `<html>` | `AppProviders` |
| `animateHero(main, {logo})` | Hero de l'accueil : couches, logo tracé au pinceau, titre, profondeur au scroll et sous la souris | `Hero.tsx` |
| `animatePage(main)` | Hero des pages intérieures (entrée, parallaxe `data-speed`), carpe → dragon du Classement | `usePageMotion` |
| `animateContent(main)` | Apparitions au scroll (grilles, podiums, barres, compteurs), bande de recrutement, chiffres, frise, organigramme - **relancé quand les données arrivent** | `usePageMotion`, `useContentMotion` |
| `pageTransition(navigate)` | Tache d'encre entre deux pages ; `InkTransition.tsx` y route tous les liens internes (clic en phase de capture), sans modifier les `<Link>` | `SiteLayout` |

Garde-fous du kit repris : `prefers-reduced-motion` coupe tout (logo net, navigation instantanée, scroll natif) ; petite machine
ou écran tactile = scroll natif et pas de parallaxe souris ; sans `.has-motion` le CSS reste lisible (hero de 100 vh au lieu de
150, soulignements visibles). Laissés sans tache d'encre : liens externes, ancres, changements de `?joueur=`, administration,
liens d'un menu déroulant. Écarts : la frise/l'organigramme/les chiffres de l'accueil et les compteurs sont animés par
`animateContent` (le kit les mettait dans `animateHero`, trop tôt pour des données chargées plus tard) ; les compteurs
remettent le texte final au démontage (le texte appartient à React) ; `clearProps` est posé sur les apparitions pour que
les survols CSS (cartes qui se soulèvent) reprennent la main.

## Écarts au kit et décisions (à valider avec Aton / le client)

- **Rouge en thème sombre** : `#d9534c` au lieu de `#b3372b` pour les textes (le rouge du kit n'atteint que 3,1:1 sur
  `#111`). Les images d'encre restent rouges (filtre `.ink`). Un seul endroit : `theme.css`.
- **Papier du thème clair : « brume chaude »** (retours utilisateurs, 2026-10) : le blanc pur éblouissait. Fond `#eeeae7`,
  cartes `#f7f4f2` (un cran plus clair pour garder le relief), bandeaux `--color-bg-2` `#e4dfdc`, lavis `#dbd5d1`,
  traits `#d3ccc8`, texte secondaire `#625955`. Encre `#111` et rouge sceau `#b3372b` inchangés (contraste 15,8:1 et 5,0:1
  sur le fond). L'or (`#957330`) et le vert « live » (`#1a8447`) sont foncés en thème clair pour rester lisibles sur ce
  fond ; le thème sombre garde les valeurs d'origine. Les plaques de logos restent blanches (logos fournis pour fond
  clair). Un seul endroit : `theme.css`.
- **Statut d'équipe** : la pastille des bannières (« Active », « En formation »…) est le champ **`division`** de l'équipe,
  saisi en administration (décision du 2026-10-02) ; les filtres de la page Équipes en sont les valeurs distinctes. Une équipe
  sans division n'a pas de pastille. Aucun champ ajouté. La couleur d'équipe existe déjà (`teams.color`).
- **« À la une »** (retour d'Erwann du 2026-10-02) : le ticker + onglets du kit est remplacé par un vrai carrousel sous le
  hero (une diapositive à la fois ; flèches, pastilles, pause, arrêt au survol), mêmes sources de données qu'avant la
  refonte. La flèche « Défiler » du hero y descend directement. Deux colonnes : événements (en cours puis à venir, 4 au
  plus), précédés du direct Twitch des créateurs en ligne en première position (les actualités ne manquent jamais de
  contenu, pas les événements), et actualités (4 au plus).
- **Bannières d'équipe** : sans tige (seul le rail du haut reste, il prend la couleur de l'équipe au survol) ; une
  bannière mène directement à la fiche complète de l'équipe, le panneau d'effectif de la page Équipes est supprimé.
- **Classement** : trois onglets comme avant la refonte - Classement (tableau), Podium (podium des équipes, podium des
  joueurs, places suivantes, meilleurs par poste), En ce moment. L'onglet « Équipes » du kit disparaît.
- **Podiums** (accueil et Classement, 2026-10-02) : cartes aux couleurs or / argent / bronze (jetons `--color-medal-*`) avec la
  photo du joueur ou le blason de l'équipe en grand, médaille numérotée, sans tache d'encre ni mention « Tête du cercle ».
  Chaque carte d'équipe porte « Voir l'équipe → » (lien vers sa page), chaque carte de joueur public « Voir la fiche → ».
  L'accueil montre désormais aussi le podium des équipes (3 premières) et non plus seulement l'équipe n°1.
- **Hero de l'accueil** : hauteur d'un écran (100 vh, plus de décor « collant » : le kit en faisait 190 vh, puis 150 vh ici,
  et rien ne bougeait pendant ce palier avant que la page ne reparte d'un coup - décision du 2026-10-02) et défilement Lenis
  un peu plus vif (0,95 s), pour que la sortie du logo ne donne plus l'impression d'un scroll freiné. Le parallaxe des couches
  n'est branché qu'à la fin de l'animation d'entrée (sinon saut au premier coup de molette) ; les brumes s'effacent dès les
  premiers pixels de scroll ; le hero suspend ses animations en boucle une fois hors de l'écran. Les grues battent des ailes (CSS) : `h_cranes.webp` du kit est
  détourée en quatre images (`h_crane_a` à `h_crane_d.webp`, une par oiseau) pour qu'aucun morceau d'un voisin n'apparaisse
  quand une aile se replie ; chacune s'anime autour de son corps, à son rythme.
- **Logo de l'accueil** (2026-10-02) : le tracé au pinceau part de la queue, en bas, remonte en arc le long du « C » puis
  enchaîne sur la tête dans le même mouvement (le kit traçait le corps de haut en bas puis la tête à part) ; le trait de la
  tête grossit progressivement. Sens inversé dans `logoPainter.ts`, le fichier `logo_lines.json` du kit est inchangé.
- **Carpe du Classement** (2026-10-02) : une seule carpe rouge (celle du kit qui restait en haut de la cascade est retirée) ;
  elle lutte contre le courant, au-dessus des autres carpes (≈ 24 s : dérive à gauche, balayage au-dessus de la carpe de droite, retour au centre, deux
  élans qui retombent, stagnation, recul, puis dernière montée accélérée et impact sur le logo qui fait naître le dragon),
  puis repart du bassin 1,5 s plus tard, en boucle (le kit : 3,6 s de montée toutes les 44 s). Les étapes sont le tableau
  `STEPS` de `animatePage` (`motion.ts`). Titres des pages intérieures : le masque de l'animation d'entrée est plus haut que la ligne,
  pour que les accents des capitales (É, Ç) ne soient plus rognés.
- **En-tête** : toujours visible (il ne se masque plus quand on descend ; écart au kit, `headerOnScroll`) ; après 60 px de
  défilement il devient légèrement translucide, avec un flou. Plus de lien Discord dans la barre (il reste dans le menu du
  compte et sur l'accueil) ; plus d'entrée « Mon profil joueur » dans le menu du compte (l'aperçu est sur la page Compte).
- **Formulaires** (Recrutement, bande « Rejoins-nous ») : fond gris clair neutre (`--color-wash`) ; rôles du recrutement
  en grille 3 × 3, sans animation.
- **Partenaires sur l'accueil** : absents du prototype ; conservés sous forme d'une bande de logos (la section disparaît
  s'il n'y en a aucun), la page Partenaires garde ses vraies données et gagne le bloc « Associe ta marque au cercle ».
- **Créateurs / Partenaires** : le kit les donne « statiques » (textes entre crochets) ; ce sont les vraies données.
- **Barres du classement** : largeur sur un score absolu (palier + division + LP), pas sur les seuls LP du palier
  (`lib/ladderScore.ts`) ; le LP affiché reste celui de l'API.
- **Menu mobile** : le kit n'a pas de menu latéral - la navigation passe sur une seconde ligne qui défile (< 1060 px).
- **Non repris** : curseur personnalisé du prototype ; réseaux sociaux factices du pied de page (liens `example.com`).
- Correctifs du kit (mode sombre : bandeau, `.teampod`, barres ; marges latérales écrasées par `.sect`/`.psec` ; couches
  d'encre plafonnées à 100 % de largeur) : marqués `[ADAPT]` dans `da.css`.
- Le disclaimer légal Riot reste en pied de page de toutes les pages (contrainte n°2).

## Recette (checklist du kit) - état

Non vérifié ici : Lighthouse (performance ≥ 85, accessibilité ≥ 90), 60 i/s sur portable standard - à mesurer sur une vraie machine. Vérifié visuellement (Chrome, données simulées) : clair/sombre, desktop/mobile 390 px, pas de défilement
horizontal, fiche ouverte depuis `?joueur=`, aperçu de fiche du Compte. Reste à confirmer sur le vrai back-end.

## Photos de joueurs en couleur

La branche `fix/photos-joueurs-en-couleur` (photo Discord par défaut, pseudo / pays / arrivée modifiables depuis le Compte, rôle de
jeu en pastilles, photos en couleur) a été fusionnée le 2026-10-02. Sur la page Compte, ses ajouts ont été repris dans la version
DA : `MyProfileForm` dans « Mon profil joueur », rôle en pastilles `.chip`. La fiche joueur DA affiche la photo effective
(`avatar_url`) en couleur.
