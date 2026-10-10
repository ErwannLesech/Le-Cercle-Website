# Le Cercle - Contexte projet pour Claude Code

## Résumé
Site web pour « Le Cercle », structure esport League of Legends (France).
Développeur solo : Erwann « R-One » Lesech. Fondateur / client : Antoine
« Aton ».

Document de référence : `docs/DAT_Le_Cercle_v1.3.docx` (Document
d'Architecture Technique). Il fixe le **minimum structurant** (les modules,
l'architecture et les contraintes techniques), pas un plan à suivre à la
lettre. Le développeur (Erwann) a **carte libre** pour faire évoluer le site
comme il l'entend : champs, options, présentation, ergonomie, petites
fonctionnalités en plus de celles du DAT, dès lors qu'elles restent dans
l'esprit du projet et de la DA. Le DAT n'est donc pas une liste limitative :
ne pas refuser une amélioration parce qu'elle n'y figure pas.

Conséquences pour Claude Code :
- Face à un choix que le DAT ne tranche pas, décider avec bon sens (et
  proposer un avis argumenté) plutôt que de bloquer ou de tout demander.
- Quand on s'écarte ou qu'on complète le DAT, le noter en une phrase dans ce
  fichier (« décision développeur du <date> », comme plus bas), de façon isolée
  et réversible, pour pouvoir en parler au client. Le DAT reste la base des
  échanges contractuels avec lui : ces écarts sont à lui présenter, pas à
  cacher.
- Les garde-fous de ce fichier restent en vigueur : périmètre Lot 1 (pas de
  Lot 2/3), contraintes d'architecture critiques, et la liste « Ce que Claude
  Code ne doit jamais faire sans confirmation explicite » (dépendances,
  paiement, `docker-compose.yml` de production, secrets).

## Statut du projet
Le développement du Lot 1 a démarré SANS validation finale du client sur
certains points encore ouverts (liste ci-dessous). Sur ces points
précis : implémenter la valeur par défaut indiquée, de façon isolée et
facilement modifiable, plutôt que de figer un choix en dur dans plusieurs
endroits du code.

## Périmètre actuel : Lot 1 uniquement
Ne pas développer le Lot 2 (Coaching) ni le Lot 3 (Merchandising), sans
logique métier derrière. Le DAT §4.1.1 (document contractuel) prévoit des
entrées de menu « visibles mais non actives » pour ces deux lots ; décision
développeur du 2026-09-19 : masquées entièrement dans la navigation pour
l'instant (bug d'affichage + choix produit), via `hidden: true` dans
`frontend/src/nav/navItems.ts` - facilement réversible, mais à valider
avec le client puisque ça s'écarte du DAT signé.

## Stack technique décidée
- Frontend : React + Vite + TypeScript
- Backend : Python + FastAPI
- Base de données : PostgreSQL
- Orchestration : Docker Compose (dev et prod)
- Hébergement cible : VPS OVH (déploiement agnostique du provider malgré ce
  choix : pas de dépendance à un service propriétaire type Vercel/Render).
  Décision développeur du 2026-09-28, à valider avec le client : PostgreSQL
  tourne en conteneur sur le VPS (l'offre managée d'OVH envisagée d'abord a
  été écartée, jugée trop coûteuse - contrepartie : sauvegardes et copie hors
  du VPS à la charge de l'équipe, cf. `deploy/backup-postgres.sh`), reverse
  proxy Caddy pour le HTTPS automatique, bot Discord non externalisé (ses
  commandes passent déjà par l'API HTTP du backend, contrainte n°9 - rien à
  isoler). Guide pas à pas, y compris les sauvegardes : `docs/deploiement-vps.md`.

## Pages / modules du Lot 1
- Accueil
- Compte / Paramètres (auth, lien Discord OAuth, lien Riot ID, langue
  FR/EN, mode jour/nuit). Connexion (bouton unique, cf. contrainte n°5) et
  premier onglet Compte (`/compte` : identité, langue/thème, récap du profil
  joueur) livrés le 2026-09-27. Lier et délier un compte Riot (formulaire et
  bouton corbeille, ajoutés le 2026-09-27) y font la même chose que `/lier` et
  `/delier` sur le Discord du classement - cf. contrainte n°9.
- Classement SoloQ (cf. contrainte critique n°1 ci-dessous). Page livrée le
  2026-09-23 (`/classement`) : podium d'équipes (LP SoloQ cumulés), recherche et
  filtres joueur/équipe, tableau (rang, rôle, équipe, palier, V/D, winrate, 5
  dernières games), badge « en jeu » et onglet « En ce moment » (parties en
  cours de tout le roster). Détail et écarts au DAT : `docs/joueurs-riot.md`.
- Équipes (présentation des joueurs de la structure) - ajout au DAT §4.1.1,
  décision développeur du 2026-09-22, à valider avec le client. Page livrée le
  2026-09-22 : anneau des équipes (`/equipes`), fiche par équipe
  (`/equipes/<slug>` : composition par poste, palmarès, chronologie) et
  administration Équipes / Joueurs. Détail et écarts au DAT : `docs/equipes.md`.
- Refonte de l'accueil - décisions développeur des 2026-09-25 (v1) et 2026-09-26 (v2),
  à valider avec le client (ajout au DAT §4.1.1). Hero plein écran : texte + boutons
  Discord / classement à gauche ; à droite un carrousel unique mêlant événements (en
  cours, puis les 3 prochains) et 2 dernières actus (`HeroSpotlight.tsx`) ; sous lui,
  le direct Twitch d'un créateur en première diapositive du même carrousel (image du live, lecteur chargé au clic seulement,
  `parent` = domaine du site) ; sous les boutons, à gauche, les 3 valeurs en trois mots, comme une devise, Focus / Respect /
  Détermination (`VALUES` dans `frontend/src/data/about.ts`, à valider avec Aton). Puis :
  équipes, aperçu du classement, partenaires + recrutement côte à côte, et « La
  structure » en dernier (chiffres sobres calculés en base, frise d'histoire,
  organigramme provisoire `ORG_HEADS` (Aton et Kerrigan, co-CEO) / `ORG_BRANCHES` (recrutement, management,
  communauté ; pôle technique retiré le 2026-10-02) avec postes « à pourvoir » menant
  au recrutement - aucune administration, Option A). Les sections Créateurs, Actualités
  et Events ne sont plus sur l'accueil (elles vivent dans le Hero) ; le manifeste est
  supprimé. Animations sobres, `prefers-reduced-motion` respecté.
- Pages légales et pied de page - décision développeur du 2026-10-02, à valider avec le
  client (ajout au DAT) : mentions légales, CGU, confidentialité et cookies
  (`/mentions-legales`, `/cgu`, `/confidentialite`, `/cookies`), bilingues, textes dans
  `frontend/src/legal/documents.ts`, identité de l'éditeur (à compléter) dans
  `frontend/src/legal/entity.ts`. Toute nouvelle collecte de données ou tout traceur doit
  mettre à jour ces textes et `LEGAL_VERSION` / `TERMS_VERSION`. Pied de page restructuré :
  le bloc « La communauté » devient un bloc Contact (Discord, email, Partenariats,
  Recrutement) et une colonne Légal, copyright en bas à gauche. Détail et points ouverts : `docs/legal.md`.
- Actualités / Event / Partenaire (CMS minimal - Option A, voir n°4)
- Créateurs (roster + statut live Twitch, cf. n°3)
- Recrutement (formulaire public + liste admin, cf. n°6)
- Espace d'administration (CMS minimal)
  Décision développeur du 2026-09-30, à valider avec le client : rôles d'administration
  (rédacteur, manager général, manager d'équipe) et page Permissions réservée aux
  administrateurs. Un champ ajouté (`players.admin_roles`, une personne = un Discord, fiche et compte reliés par `discord_id`), rôles définis en code
  (`app/core/permissions.py`) - cf. `docs/roles-administration.md`.
  Ajustements du 2026-09-30 (même décision, à valider avec le client) : (1) les droits
  accordés depuis Permissions s'appliquent sans reconnexion (session relue par le frontend
  toutes les minutes et au retour sur l'onglet) ; (2) `ADMIN_DISCORD_IDS` désigne les
  administrateurs principaux, seuls à nommer/retirer d'autres administrateurs depuis le site
  (`users.is_admin`, ou `players.admin_invited` avant la première connexion) ; (3) thème à trois choix, système / clair / sombre, système par défaut
  (`ThemePreference`, `AppProviders.tsx`, stocké en localStorage) ; (4) le joueur déclare son
  rôle de jeu depuis `/compte` (`PUT /api/players/me/position`, postes de jeu seulement, un
  poste de staff posé par l'admin n'est pas modifiable).
  Décision développeur du 2026-09-30, à valider avec le client : journal d'audit pour la
  modération (rubrique « Journal », administrateurs seulement) - table `audit_logs`, qui a
  changé quoi avec le texte avant/après (dont le récit modifié par le joueur lui-même),
  écriture seule, sans IP, purge à 12 mois (`AUDIT_RETENTION_DAYS`), anonymisation de
  l'acteur possible (`audit.anonymize_actor`). Couvre pour l'instant équipes, joueurs, comptes
  Riot et permissions - cf. `docs/journal-audit.md` (RGPD, limites, suite).

## Contraintes d'architecture critiques

1. **Pas de worker Riot séparé : c'est le backend FastAPI qui met à jour
   le classement** (décision développeur du 2026-09-19, DAT v1.3 §3.3).
   Une fonction de rafraîchissement unique (ex. `app/services/riot_refresh.py`,
   à créer) interroge l'API Riot puis enregistre le résultat en base. Les
   pages (Accueil, Classement) ne font que lire la base : aucun appel Riot
   au rendu, et jamais depuis le frontend. Cette fonction est déclenchée :
   (a) depuis le site, par le bouton « Actualiser mon classement » (réponse
   immédiate, exécution en arrière-plan) ; (b) automatiquement toutes les
   X minutes par une tâche périodique lancée avec le backend (boucle
   asyncio dans le `lifespan` FastAPI ; alternative acceptable : cron du VPS
   appelant un endpoint interne protégé par un secret).
   Garde-fous : un seul processus backend (verrou en mémoire contre les
   rafraîchissements simultanés) ; un délai minimum entre deux
   rafraîchissements d'un même compte ; pas de nouvelle dépendance
   (APScheduler, Celery, Redis…) sans confirmation. **Tout** appel Riot -
   tâche périodique ou bouton - passe par un limiteur de débit centralisé
   (ex. `app/core/rate_limiter.py`, à créer) respectant les rate limits
   Riot ; la réponse peut être différée plutôt qu'instantanée, mais aucun
   appel ne doit jamais contourner ce limiteur. La clé API Riot est lue
   depuis une variable d'environnement (`RIOT_API_KEY`), jamais en dur dans
   le code. Le projet tourne actuellement avec une clé de développement en
   attendant l'obtention d'une clé Production (demande en cours).

   Réalisé le 2026-09-22 (backend seul, pages du site à faire) :
   `app/core/rate_limiter.py` (limiteur, `RIOT_RATE_LIMITS`),
   `app/services/riot_api.py` (seule porte de sortie vers Riot),
   `app/services/riot_refresh.py` (la fonction de rafraîchissement unique),
   `app/services/riot_queue.py` (file d'attente, un seul fil d'exécution),
   `app/cli/riot_sync.py` (déclenchement à la main ou par cron). Détail et
   exploitation : `docs/joueurs-riot.md`.
   Garde-fous supplémentaires, décision développeur du 2026-09-22 : le
   limiteur étant propre à chaque processus, ne jamais faire tourner le
   script et la tâche périodique en même temps.

   Décision développeur du 2026-09-23, à valider avec le client : la tâche
   périodique est activée par défaut (`RIOT_SYNC_ENABLED=true`, désormais
   toutes les 5 min - `RIOT_SYNC_INTERVAL_SECONDS=300`, au lieu de 15 min
   désactivée), pour que l'indicateur « synchronisé il y a Xmin » de la page
   Classement ait un sens même avec la clé de développement - un passage en
   échec (clé expirée) s'y voit directement (l'indicateur cesse d'avancer),
   ce qui vaut mieux que l'éteindre. Un second suivi périodique, indépendant
   mais passant par la MÊME file et le MÊME limiteur (`riot_queue.py`,
   scope `live`, déclenché par `app/main.py` en parallèle du premier), tient
   à jour l'onglet « En ce moment » : tout le roster, toutes les 2 min
   (`RIOT_LIVE_SYNC_ENABLED=true`, `RIOT_LIVE_SYNC_INTERVAL_SECONDS=120`).
   Ensemble, ces deux tâches consomment ~88 % du budget d'une clé de
   développement (~44 appels/min sur un plafond de ~50/min) : peu de marge
   pour le bouton public ou l'administration en cas de pic - confortable en
   revanche avec une clé de production. Détail des calculs :
   `docs/joueurs-riot.md`. Partie en cours : Riot n'expose AUCUN score en
   direct (kills, or, objectifs) par son API publique, seulement qui joue
   quoi (champion, sorts, runes, bans, équipes) - l'onglet « En ce moment »
   le dit explicitement plutôt que de laisser croire à une limitation du site.

2. **Disclaimer légal Riot obligatoire**, à afficher en pied de page de
   toutes les pages : texte exact dans `docs/riot-legal-disclaimer.txt`.

3. **Statut live Twitch** : via Twitch EventSub (webhooks), jamais par
   polling actif. Un identifiant de chaîne publique suffit, pas besoin
   d'OAuth de la part du créateur. La page Créateurs est un roster
   (fiche par créateur + badge « En direct » quand pertinent), pas une
   page qui n'existe que quand quelqu'un est en live.

   Décision développeur du 2026-09-21 : la fiche créateur ajoute au DAT une
   spécialité et une présentation FR/EN, des liens vers d'autres réseaux
   (YouTube, X, Instagram, TikTok, Discord, site - `SOCIAL_NETWORKS`, backend
   et frontend), une visibilité et un ordre ; l'encart « En direct » figure en
   tête de la page Créateurs et dans le Hero de l'accueil. Twitch reste la
   seule plateforme suivie en live (point ouvert n°11) - à valider avec le
   client. L'abonnement EventSub reste inactif tant que Twitch n'est pas
   configuré : cf. `docs/createurs-twitch.md`.

4. **CMS : Option A (minimale)** - gestion des posts Actualités/
   Événements uniquement (CRUD + média). Partenaires et Créateurs :
   liste simple (nom, logo/avatar, lien), sans éditeur de mise en page.
   Décision développeur du 2026-09-20 : les partenaires ont en plus un
   niveau (principal / officiel / soutien, isolé dans `PARTNER_TIERS`,
   backend et frontend), une présentation FR/EN et une visibilité - à
   valider avec le client (cf. Points ouverts du classeur de mapping).
   Décision développeur du 2026-09-21 : les événements ont leur propre
   modèle (tables `events`, `event_stages`, `event_matches`, `event_results`,
   `event_images`) plutôt que `posts.kind = 'event'` - statut déduit des dates,
   bracket saisi dans l'administration (élimination directe, double élimination,
   poules, classement libre), podium et visuels, mise en avant à l'accueil.
   Le bracket est repéré par coordonnées pour qu'un futur import (Challonge,
   start.gg…) écrive dans les mêmes tables. À valider avec le client (cf.
   `docs/evenements.md`).
   Décision développeur du 2026-09-25, à valider avec le client : nouveau format
   de phase « Championnat » (`league`, poule unique, aller ou aller-retour, aussi
   proposé aux poules) et classement de poule/championnat saisissable à la main
   (`event_standings`) pour les compétitions rétroactives - cf. `docs/evenements.md`.
   Ne pas construire un système de menu dynamique ni un CMS headless
   complet.

5. **Comptes** : email/mot de passe OU connexion Discord OAuth. RGPD
   minimal dès le départ : consentement explicite à l'inscription,
   mot de passe hashé (jamais en clair), et prévoir dès le modèle de
   données la possibilité d'export/suppression des données sur demande.

   Décision développeur du 2026-09-27, à valider avec le client : connexion et
   inscription ne sont plus deux chemins choisis AVANT de passer par Discord
   (choix impossible à faire sans savoir si un compte existe déjà) mais un seul
   bouton - le backend découvre après coup, au retour de Discord, s'il faut
   créer le compte. S'il le faut, le profil Discord est mis de côté le temps
   d'une confirmation RGPD explicite (`lc_pending_signup`, jeton signé, 10 min) ;
   rien n'est créé sans ce geste. Détail : `app/api/auth.py`.

   Décision développeur du 2026-09-27, à valider avec le client : premier onglet
   Compte (`/compte`, DAT §4.1.2) - identité, langue/thème, et un récap du profil
   joueur retrouvé par le même `discord_id` que le bot du classement
   (`GET /api/players/me`, contrainte n°9) : équipe et comptes Riot avec leur
   rang, s'il y en a. Lier et délier un compte s'y fait maintenant aussi
   directement (cf. contrainte n°9, même jour) : ce n'est plus réservé au bot
   Discord. Export/suppression des données restent à construire (le modèle de
   données le permet déjà : `deletion_requested_at`).

6. **Recrutement → Créateurs** : une candidature « Créateur » validée
   par un administrateur doit alimenter directement la table utilisée
   par la page Créateurs (pas de double saisie, pas deux modèles de
   données séparés pour la même information).

   Décision développeur du 2026-09-20 : le formulaire propose 9 rôles au lieu
   des 4 du DAT §4.1.6 (joueur, coach, analyste, manager, staff, community
   manager, créateur, design & vidéo, autre) - isolés dans `APPLICATION_ROLES`
   (backend) / `ROLE_KEYS` (frontend) et la contrainte CHECK de
   `applications.role_sought` - à valider avec le client. « Coach » = poste à
   pourvoir, pas le service payant du Lot 2. Chaque candidature notifie
   l'équipe par un bot Discord (API REST, salon privé) ET par email (SMTP),
   canaux facultatifs et indépendants (TODO du DAT §4.1.6 tranché) : cf.
   `docs/notifications-recrutement.md`. La liste admin des candidatures et le
   passage « Créateur » → `creators` restent à faire.

7. **Palette DA** : fond blanc, texte/traits noirs, touche discrète de
   rouge profond (encre de chine), esthétique encre de chine. Décision du
   2026-09-19 : le doré n'est plus l'accent par défaut (reste disponible
   comme accent secondaire ponctuel si besoin, cf. `--color-accent-gold`
   dans theme.css). Variables CSS centralisées dans
   `frontend/src/styles/theme.css` - ne pas coder de couleurs en dur
   ailleurs dans les composants. Décision développeur du 2026-09-23 : la
   page Classement code victoire/défaite (5 dernières games) en doré
   (`--color-accent-gold`) / rouge encre (`--color-accent-red`) plutôt qu'en
   bleu/rouge - la DA n'a pas de bleu, ces deux tokens existent déjà.

8. **Chronologie et résultats d'une équipe : saisis à la main** (décision
   développeur du 2026-09-22). Table `team_milestones`, enregistrée avec
   l'équipe et remplacée en bloc, comme les phases d'un événement. Un jalon de
   type « result » portant une place alimente À LA FOIS la frise et le palmarès :
   une seule saisie, deux affichages - ne pas créer une seconde table de
   résultats. Aucun lien automatique avec le module Événements : une équipe du
   Cercle n'est pas identifiable dans un bracket saisi en texte libre. Le récit
   d'une fiche joueur (phrase signature, moment marquant, arrivée au Cercle) est
   ENTIÈREMENT facultatif : l'affichage s'adapte à ce qui est rempli, sans cadre
   vide. Les champions fétiches, eux, sont AUTOMATIQUES (les plus joués du compte
   principal, `riot_accounts.recent_champions`) ; la saisie ne sert que de
   surcharge. La fiche d'un joueur montre les rangs SoloQ ET Flex (`riot_ranks`,
   déjà en base) ; le classement du site reste la SoloQ seule (DAT §4.1.4). À
   valider avec le client (cf. `docs/equipes.md`).

9. **Joueurs, équipes et comptes Riot : trois notions distinctes**
   (décision développeur du 2026-09-22). Un joueur (`players`) est une
   PERSONNE : poste, avatar, pays, présentation FR/EN, réseaux, aucune donnée
   d'état civil. Un compte Riot (`riot_accounts`) est un compte de jeu,
   rattaché à un joueur ou non - les comptes de la communauté figurent au
   classement sans fiche joueur. Ne pas fusionner les deux : un joueur peut
   avoir plusieurs comptes et ne doit apparaître qu'une fois sur la page
   Équipes. Les rangs de TOUTES les files classées sont enregistrés
   (`riot_ranks`, SoloQ et Flex : un seul appel Riot renvoie les deux), mais
   le classement du site n'affiche que la SoloQ (DAT §4.1.4). L'historique
   (`riot_matches`, `riot_match_players`) ne conserve que les performances de
   NOS comptes : les autres participants d'une partie ne sont pas enregistrés
   (RGPD). Écarts au DAT à valider avec le client : cf. la fin de
   `docs/joueurs-riot.md`.

   Décision développeur du 2026-09-29, à valider avec le client : sous les podiums du
   classement, un bloc « meilleurs par poste » (`RoleLeaders.tsx`) montre le compte le mieux classé
   de chaque poste (top → support) ; et la page d'un événement affiche ses phases en onglets
   (`StageTabs`, `EventDetail.tsx`) au lieu de les empiler.

   Décision développeur du 2026-09-23 : `teams` gagne un champ `color` (hex,
   facultatif) - ajout au DAT, à valider avec le client - qui liseré la ligne
   d'une équipe au classement et son bloc au podium. Les 10 participants
   d'une partie en cours (onglet « En ce moment ») ne sont, comme
   l'historique, jamais identifiés au-delà de nos propres comptes : champion,
   équipe et sorts seulement pour les adversaires (`riot_live_games`, RGPD).

   Décision développeur du 2026-09-27, à valider avec le client : le classement
   s'ouvre à la communauté du Discord via un bot (`/lier`, `/delier`, `/rang`,
   `/classement`, Interactions Endpoint HTTP - pas de connexion gateway,
   toujours un seul processus backend). `/lier` rattache le compte Riot (un
   seul appel Riot, même limiteur/même file que le reste) à un VRAI joueur
   (`players`), retrouvé par `discord_id` (stable, jamais le pseudo) ou créé à
   la volée (`team_id` NULL, `is_global_staff` false, pseudo Discord par
   défaut) - jamais un compte orphelin : la fiche existe et se gère tout de
   suite en administration. `/delier` ne retire jamais un compte qu'un
   administrateur a rattaché à la main, et ne supprime la fiche que si elle
   redevient vide ET n'est rattachée à aucune équipe ni cochée staff global.
   `players` gagne un champ `is_global_staff` (ajout au DAT) : coché à la main
   pour le staff sans équipe (head coach, manager général, recruteur…) - seuls
   ces joueurs-là apparaissent dans la section « sans équipe » de la page
   publique Équipes ; un joueur communauté (`is_global_staff` false) y reste
   invisible tant qu'un administrateur ne l'a pas coché ou rattaché à une
   équipe. Détail, garde-fous et mise en place pas à pas :
   `docs/discord-classement.md`.

   Décision développeur du 2026-09-27, à valider avec le client : la page
   Compte du site (`/compte`) offre maintenant le même geste que `/lier` et
   `/delier` - un formulaire Riot ID et un bouton corbeille par compte
   (`POST`/`DELETE /api/players/me/riot-accounts`), qui passent par les MÊMES
   fonctions que le bot (`teams.get_or_create_player_by_discord`,
   `riot_accounts.count_self_service` / `delete_self_service`), avec
   `source = 'site'` plutôt que `'bot'`. Le plafond de comptes self-service
   (`DISCORD_LADDER_MAX_ACCOUNTS_PER_PERSON`) est désormais PARTAGÉ entre les
   deux canaux (compte les sources `bot` ET `site` ensemble) pour qu'on ne
   puisse pas le contourner en mélangeant Discord et site ; `/delier` retire
   du même coup les comptes liés depuis le site. Comme sur Discord, un compte
   qu'un administrateur a rattaché à la main (`source = 'admin'`) n'est
   jamais retirable depuis cette page. Détail : `docs/discord-classement.md`.

   Décision développeur du 2026-09-29, à valider avec le client : (1) au classement,
   la première ligne d'un compte est le pseudo du JOUEUR rattaché (`players.handle`,
   le même pour tous ses comptes Riot), à défaut le nom du compte ; le Riot ID reste en
   seconde ligne. (2) `players` gagne `is_approved` (faux par défaut, ajout au DAT) :
   coché à la main en administration, il affiche une coche « certifié par Le Cercle »
   (`CertifiedBadge`, sceau d'encre + infobulle) UNIQUEMENT dans la modale de détail du
   joueur (pas de coche partout ailleurs, retour du 2026-09-29) - pour distinguer la structure et sa communauté proche
   de n'importe qui ayant lié un compte. Ne pas confondre avec `users.is_approved`
   (validation d'un compte du site) ; le joueur ne peut jamais le cocher lui-même.
   (3) Le panneau « Récit » de l'administration (phrase signature, champions, moment
   marquant, arrivée, réseaux) est modifiable par le joueur lui-même depuis `/compte`
   (`PUT /api/players/me/story`, `PlayerStoryIn`, retrouvé par `discord_id`) ; rien
   d'autre n'est ouvert (équipe, poste, visibilité, certification restent admin).
   (4) L'icône d'invocateur et le niveau de chaque compte Riot s'affichent sur la
   page Compte et la fiche joueur (déjà récupérés par la synchronisation Riot).

   Décision développeur du 2026-10-09, à valider avec le client : au classement, tout compte
   rattaché à un joueur ouvre sa fiche, y compris un joueur de la communauté sans équipe (la règle
   « jamais de fiche pour la communauté » est levée ; seul un compte sans joueur reste sans fiche).
   L'annuaire des fiches (`playerDirectory.ts`) lit tous les joueurs visibles (`/api/players`) ; la
   page publique Équipes, elle, ne montre toujours que les équipes et le staff global coché.

   Décision développeur du 2026-10-09, à valider avec le client : coche « Verrouiller la fiche
   (modération) » sur chaque fiche joueur de l'administration (`players.is_locked`, ajout au DAT,
   permission `players` complète seulement, pas le manager d'équipe). À la pose du verrou, le
   serveur efface la présentation (bio) et le récit, écrit « Le Cercle modération » en phrase signature (`LOCK_QUOTE`,
   `teams.apply_lock`) et retire la certification ; la personne passe en lecture seule (page
   Compte, `/lier` et `/delier`, plus d'actualité : `can_contribute` faux). L'état n'est exposé
   qu'au propriétaire (`MyPlayerOut`, `GET /api/players/me`), jamais sur les routes publiques ;
   journalisé dans l'audit (`is_locked`, avant/après du récit). Lever le verrou ne restaure ni le récit
   ni la certification. Même jour : la présentation (`description` / `description_en`) rejoint
   `PlayerStoryIn`, donc le joueur écrit sa propre bio depuis `/compte` ; et l'éditeur de fiche
   de l'administration passe en cinq onglets (Profil, Histoire, Réseaux, Riot Games, Réglages) au lieu de
   trois, pour alléger le premier et le récit.

   Décision développeur du 2026-09-23, à valider avec le client : sans logo,
   une équipe est représentée par la lettre grecque de son nom (`greekLetterOf`,
   `frontend/src/lib/teamStyle.ts`) sur sa couleur ; sans bandeau, l'en-tête de
   sa fiche est un aplat de cette couleur. L'encre (claire/sombre) est calculée
   d'après la luminance du fond (`inkOn`) pour rester lisible dans les deux thèmes.

   Correctif du 2026-09-27 : effacer un Riot ID dans la fiche joueur (admin)
   supprimait le compte (`riot_accounts.player_id = NULL`) plutôt que de le
   détacher réellement - il restait donc au classement sans fiche, sans
   qu'aucune page d'administration permette de le retrouver ni de l'effacer
   ensuite. Le bouton supprime désormais le compte pour de bon
   (`AdminPlayerEditor.tsx`, `syncAccounts`). Le modèle (`player_id` nullable,
   compte de communauté sans fiche) reste inchangé - seul ce point d'entrée,
   le seul à produire un orphelin, est corrigé.

Décision développeur du 2026-09-30, à valider avec le client : messages des bots Discord et
email de candidature stylisés (DA du site). Bot classement : podium en trois cartes + tableau,
cartes de rang, encarts de confirmation/erreur (`app/services/discord_embeds.py`). Bot
candidature : mention de deux rôles, chef recruteur et recruteur (`DISCORD_RECRUITMENT_HEAD_ROLE_ID`
en plus de `DISCORD_RECRUITMENT_ROLE_ID`) ; email en HTML avec repli texte brut ; `SITE_URL`
ajoute les liens vers le site. Aucune dépendance ajoutée.

Décision développeur du 2026-09-30, à valider avec le client : (1) photo d'un joueur =
celle saisie en administration, sinon l'avatar Discord de son compte du site (`users.avatar_url`,
même `discord_id`), sinon l'icône du compte Riot principal ; `PlayerOut.avatar_url` porte la
photo effective, `PlayerAdmin.custom_avatar_url` seulement la saisie. (2) Depuis `/compte`, le
joueur règle aussi son pseudo, son pays et sa date d'arrivée (`PUT /api/players/me/profile`,
`PlayerProfileIn`, journalisé) ; le rôle de jeu devient une rangée de boutons, sans texte d'aide.

Décision développeur du 2026-10-01, à valider avec le client : refonte graphique du frontend « Saison 1 - le sceau rouge »
(kit d'intégration d'Aton, branche `feature/refonte-da-saison-1`) ; back-end, API et routes inchangés. Tokens dans
`theme.css`, composants dans `styles/da.css` (écarts au kit marqués `[ADAPT]`), animations GSAP isolées dans
`lib/motion.ts` (`gsap` ajouté le 2026-10-02 sur validation d'Erwann). La pastille « statut » des bannières d'équipe est le
champ `division` ; le carrousel « À la une » (sous le hero, flèche « Défiler » du hero) reprend les événements et actualités ; les bannières d'équipe, sans tige, mènent directement à la fiche de l'équipe ; la fiche joueur est une modale globale pilotée
par `?joueur=` ; les partenaires gardent une bande de logos à l'accueil. Détail et liste des écarts :
`docs/refonte-da-saison-1.md`.

Décision développeur du 2026-10-02, à valider avec le client : (1) mise en page fluide - marges latérales de 10 % de
chaque côté dès 1100 px (`--gut` / `--shell-gutter`, `theme.css`) au lieu d'un plafond à 1280 px ; (2) le panneau « À la
une » devient deux carrousels côte à côte, événements (précédés du direct Twitch) à gauche, actualités à droite, visuel
16:9 au-dessus du texte (`Spotlight.tsx`), car l'ancien carrousel unique était trop étiré sur grand écran ; vignettes
d'actualité et cartes créateur à ratio fixe (16:9, 4:3) plutôt qu'à hauteur fixe ; (3) numérotation 01, 02… retirée des
sections de l'accueil ; (4) formats d'image conseillés par emplacement (ratio, dimensions, poids, où le visuel
s'affiche), source unique `frontend/src/lib/imageSpecs.ts`, rappelés sous chaque champ image de l'administration
(`ImageField`) avec un avertissement non bloquant si l'image est petite ou de mauvais ratio, et récapitulés dans une
rubrique « Visuels » (`/admin/visuels`) ; (5) numérotation retirée aussi entre les catégories de `/partenaires` et
`/events` (les listes d'étapes du recrutement et de l'offre partenaires restent numérotées) ; (6) dépendance **Pillow**
ajoutée au backend sur demande d'Erwann (2026-10-02) : à l'import, l'image est vérifiée, redressée, réduite à 2400 px
et réencodée en WebP, avec trois déclinaisons (480/960/1600) pour le `srcset` (`app/services/media.py`,
`lib/mediaSrcSet.ts`) ; les anciens fichiers et les liens externes restent servis tels quels.

Décision développeur du 2026-10-05, à valider avec le client : socle de référencement Google
(ajout au DAT) - balises par page (titre, description, canonical, Open Graph, `noindex` pour compte /
connexion / admin), données structurées schema.org (organisation, équipe, événement, actualité),
`/sitemap.xml` généré par le backend, vraie 404 côté Caddy pour les adresses inconnues, image de
partage `og-cover.png`. Sans dépendance ni traceur. Détail, limites (pas de prérendu) et démarches
hors code : `docs/seo.md`.

Décision développeur du 2026-10-07, à valider avec le client (ajout au DAT §4.1.3) : notes et
contributions sur les actualités. (1) Chaque actualité reçoit des notes de 1 à 5 étoiles (une par compte
connecté, modifiable ; l'auteur ne note pas la sienne), moyenne et nombre d'avis sur les cartes, tri « mieux
notées » bayésien (`post_ratings`, `BAYES_PRIOR`). (2) `posts` gagne `source` (officielle / communauté, filtre
et pastille sur la page Actualités) et un état de modération `review_status`. (3) Un joueur dont la fiche est
certifiée (`players.is_approved`) écrit des actualités depuis le site (`/contribuer`, `/api/community/posts`) ;
elles passent « à confirmer » et ne paraissent qu'après validation (permission `posts`, onglet « À confirmer »
de l'administration, validation/refus journalisés), le bot Discord du recrutement prévenant un salon dédié
(`DISCORD_MODERATION_CHANNEL_ID`, `DISCORD_MODERATION_ROLE_IDS`). Textes légaux et `LEGAL_VERSION` /
`TERMS_VERSION` mis à jour (`2026-10-07`). Détail, garde-fous et limites : `docs/actualites-notes-contributions.md`.

Décision développeur du 2026-10-09, à valider avec le client : (1) comptes sociaux de la structure
(Discord, X, Instagram, TikTok, adresse de contact) centralisés dans `frontend/src/data/socials.ts`,
lus par le pied de page (rangée d'icônes), le bouton Discord, l'adresse de contact de
`legal/entity.ts` et le `sameAs` du JSON-LD (injecté dans `index.html` par `vite.config.ts`) ; le Twitch et
le YouTube du Cercle n'existant pas encore, ceux d'Aton y figurent en `provisional: true` (hors `sameAs`).
(2) Infobulles d'aide « ? » (`components/ui/info-tip.tsx`, option `tip` de `Field`, `CheckField`), réservées
aux réglages qu'un libellé n'explique pas (administration des joueurs, actualités, équipes, événements,
permissions, éditeur Markdown, podium d'équipes). (3) Textes d'aide harmonisés (« Facultatif : … »,
points finaux). (4) Code mort retiré (`data/api.ts`, `hooks/useMockData.ts`, données factices).
(5) Correctif : `Settings` ignore les variables `VITE_*` du `.env` racine (le backend refusait de démarrer
hors Docker). Liste des éléments encore à compléter : `docs/a-faire.md`.

Décision développeur du 2026-10-10, à valider avec le client : identité légale de l'éditeur renseignée dans
`frontend/src/legal/entity.ts` d'après sa réponse du 2026-10-01 (EI d'Antoine Debreil, SIREN/SIRET,
directeur de la publication et référent RGPD, téléphone d'OVH) ; mention Riot alignée mot pour mot sur la
politique développeur de Riot ; `LEGAL_VERSION` / `TERMS_VERSION` à `2026-10-10`. L'adresse du siège
est publiée (sur décision du développeur, elle est exigée par la LCEN pour un éditeur professionnel) ; le
téléphone de l'éditeur, exigé aussi, n'a pas été communiqué (`phone` à `null`, les pages sautent la ligne).
Détail : `docs/legal.md`.

## Points encore ouverts - ne pas figer en dur (voir DAT §10)

- **Contenu du CMS bilingue ou interface seule ?** → implémenter le
  sélecteur FR/EN sur l'interface uniquement pour l'instant ; prévoir
  un champ `locale` nullable sur le modèle de contenu éditorial pour ne
  pas bloquer une extension ultérieure sans migration lourde.
- **Inscription libre vs validation manuelle des comptes ?** →
  implémenter l'inscription libre par défaut, avec un champ
  `is_approved` sur le compte pour basculer facilement vers une
  validation manuelle si le client le demande.
- **Deux effets de fluidité (transition de page vs carrousel de
  contenu)** → ne pas les développer avant validation sur maquette avec
  le client, pour éviter de refaire le travail deux fois. Exception,
  décision développeur du 2026-09-21 : le bandeau des événements « en
  cours » (page Events, Hero d'accueil) est un petit carrousel - un élément à
  la fois, flèches, pause, arrêt au survol, `prefers-reduced-motion` respecté
  (`hooks/useCarousel.ts`, `components/events/`). Le défilement continu
  de blocs et la transition de page restent à valider.
- **Fréquence de rafraîchissement du classement** → décision développeur du
  2026-09-23 : 5 minutes (`RIOT_SYNC_INTERVAL_SECONDS`), tâche ACTIVÉE par
  défaut (`RIOT_SYNC_ENABLED=true`, cf. contrainte n°1) plutôt que désactivée
  en attendant la clé Production, pour que l'indicateur de fraîcheur de la
  page Classement soit vivant dès aujourd'hui ; ajustable sans redéploiement,
  et ce qu'elle va chercher reste isolé dans `RIOT_SYNC_SCOPE` (défaut :
  `ladder`). Idem pour le suivi « en direct » du roster, 2 minutes
  (`RIOT_LIVE_SYNC_INTERVAL_SECONDS`, `RIOT_LIVE_SYNC_ENABLED=true`). À
  valider avec le client (budget détaillé dans `docs/joueurs-riot.md`).

## Conventions de code
- Commits : Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`,
  `refactor:`, `test:`)
- Branches : `feature/<nom>`, `fix/<nom>`
- Backend : formaté avec `ruff`, type hints obligatoires sur les
  fonctions publiques
- Frontend : `eslint` + TypeScript strict
- Ponctuation : **jamais de tiret cadratin** (le long tiret, U+2014, que les
  LLM sèment partout) nulle part dans la codebase : code, commentaires, textes
  de l'interface, documentation, liens, messages de commit et de PR, y compris
  dans ce fichier. Utiliser un trait d'union simple (`-`), une virgule, deux
  points, des parenthèses ou un pipe (`|`) selon le cas. Pour une incise,
  préférer les virgules ou les parenthèses à deux traits d'union. Décision
  développeur du 2026-10-09 : tous les tirets cadratins existants ont été
  remplacés. Vérification : `git grep -nI -P '\x{2014}'` ne doit rien renvoyer
  (les documents Word du dossier `docs/`, binaires, sont hors périmètre).
- Auteur des commits : Erwann Lesech <lesech.erwann@gmail.com> -
  uniquement. Ne jamais ajouter Claude comme co-auteur ou collaborateur
  (pas de ligne `Co-Authored-By: Claude`, pas de mention « Generated
  with Claude Code », ni aucune variante similaire) dans les messages
  de commit ou les descriptions de pull request.

## Ce que Claude Code ne doit jamais faire sans confirmation explicite
- Ajouter une dépendance ou un flux de paiement (Stripe, etc.) - hors
  périmètre du Lot 1
- Modifier `docker-compose.yml` d'une manière qui impacterait un
  déploiement de production existant
- Committer un fichier `.env` réel ou toute clé/secret en clair
