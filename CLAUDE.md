# Le Cercle — Contexte projet pour Claude Code

## Résumé
Site web pour « Le Cercle », structure esport League of Legends (France).
Développeur solo : Erwann « R-One » Lesech. Fondateur / client : Antoine
« Aton ».

Document de référence contractuel : `docs/DAT_Le_Cercle_v1.2.docx`
(Document d'Architecture Technique). En cas de doute sur une
fonctionnalité ou son périmètre, ce document fait foi — ne pas
improviser une fonctionnalité qui n'y figure pas.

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
`frontend/src/nav/navItems.ts` — facilement réversible, mais à valider
avec le client puisque ça s'écarte du DAT signé.

## Stack technique décidée
- Frontend : React + Vite + TypeScript
- Backend : Python + FastAPI
- Base de données : PostgreSQL
- Orchestration : Docker Compose (dev et prod)
- Hébergement cible : VPS (fournisseur non encore choisi — prévoir un
  déploiement agnostique du provider, pas de dépendance à un service
  propriétaire type Vercel/Render)

## Pages / modules du Lot 1
- Accueil
- Compte / Paramètres (auth, lien Discord OAuth, lien Riot ID, langue
  FR/EN, mode jour/nuit)
- Classement SoloQ (cf. contrainte critique n°1 ci-dessous)
- Actualités / Event / Partenaire (CMS minimal — Option A, voir n°4)
- Créateurs (roster + statut live Twitch, cf. n°3)
- Recrutement (formulaire public + liste admin, cf. n°6)
- Espace d'administration (CMS minimal)

## Contraintes d'architecture critiques

1. **Le worker périodique reste le mécanisme par défaut** pour synchroniser
   le classement et le statut live. Un appel direct à l'API Riot déclenché
   par une action utilisateur (ex. bouton « Actualiser mon classement »)
   est autorisé en complément — notamment une fois la clé API Production
   obtenue — mais uniquement s'il passe par un limiteur de débit centralisé
   (ex. `app/core/rate_limiter.py`, à créer) respectant les rate limits
   Riot. La réponse peut être différée (mise en file d'attente) plutôt
   qu'instantanée, mais aucun appel Riot — worker ou utilisateur — ne doit
   jamais contourner ce limiteur. La clé API Riot est lue depuis une
   variable d'environnement (`RIOT_API_KEY`), jamais en dur dans le code.
   Le projet tourne actuellement avec une clé de développement en
   attendant l'obtention d'une clé Production (demande en cours).

2. **Disclaimer légal Riot obligatoire**, à afficher en pied de page de
   toutes les pages : texte exact dans `docs/riot-legal-disclaimer.txt`.

3. **Statut live Twitch** : via Twitch EventSub (webhooks), jamais par
   polling actif. Un identifiant de chaîne publique suffit, pas besoin
   d'OAuth de la part du créateur. La page Créateurs est un roster
   (fiche par créateur + badge « En direct » quand pertinent), pas une
   page qui n'existe que quand quelqu'un est en live.

4. **CMS : Option A (minimale)** — gestion des posts Actualités/
   Événements uniquement (CRUD + média). Partenaires et Créateurs :
   liste simple (nom, logo/avatar, lien), sans éditeur de mise en page.
   Ne pas construire un système de menu dynamique ni un CMS headless
   complet.

5. **Comptes** : email/mot de passe OU connexion Discord OAuth. RGPD
   minimal dès le départ : consentement explicite à l'inscription,
   mot de passe hashé (jamais en clair), et prévoir dès le modèle de
   données la possibilité d'export/suppression des données sur demande.

6. **Recrutement → Créateurs** : une candidature « Créateur » validée
   par un administrateur doit alimenter directement la table utilisée
   par la page Créateurs (pas de double saisie, pas deux modèles de
   données séparés pour la même information).

7. **Palette DA** : fond blanc, texte/traits noirs, touche discrète de
   rouge profond (encre de chine), esthétique encre de chine. Décision du
   2026-09-19 : le doré n'est plus l'accent par défaut (reste disponible
   comme accent secondaire ponctuel si besoin, cf. `--color-accent-gold`
   dans theme.css). Variables CSS centralisées dans
   `frontend/src/styles/theme.css` — ne pas coder de couleurs en dur
   ailleurs dans les composants.

## Points encore ouverts — ne pas figer en dur (voir DAT §10)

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
  le client, pour éviter de refaire le travail deux fois.
- **Fréquence de rafraîchissement du classement** → démarrer à 15
  minutes (`RIOT_SYNC_INTERVAL_SECONDS`), ajustable sans redéploiement.

## Conventions de code
- Commits : Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`,
  `refactor:`, `test:`)
- Branches : `feature/<nom>`, `fix/<nom>`
- Backend : formaté avec `ruff`, type hints obligatoires sur les
  fonctions publiques
- Frontend : `eslint` + TypeScript strict
- Auteur des commits : Erwann Lesech <lesech.erwann@gmail.com> —
  uniquement. Ne jamais ajouter Claude comme co-auteur ou collaborateur
  (pas de ligne `Co-Authored-By: Claude`, pas de mention « Generated
  with Claude Code », ni aucune variante similaire) dans les messages
  de commit ou les descriptions de pull request.

## Ce que Claude Code ne doit jamais faire sans confirmation explicite
- Ajouter une dépendance ou un flux de paiement (Stripe, etc.) — hors
  périmètre du Lot 1
- Modifier `docker-compose.yml` d'une manière qui impacterait un
  déploiement de production existant
- Committer un fichier `.env` réel ou toute clé/secret en clair
