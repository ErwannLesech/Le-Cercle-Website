# Le Cercle - Contexte projet pour Claude Code

## Résumé
Site web pour « Le Cercle », structure esport League of Legends (France).
Propriétaire du code et développeur : Erwann « R-One » Lesech. Antoine « Aton »,
fondateur de la structure, est un collaborateur bénévole : les choix se font en
accord avec lui, mais il n'y a ni client, ni contrat, ni validation formelle à
obtenir. Les décisions de produit et de technique reviennent à Erwann.

La version 1 du site est terminée. Les fonctionnalités actuelles font foi et ne
sont plus à justifier par rapport à un cahier des charges. Le DAT
(`docs/DAT_Le_Cercle_v1.3.docx`) reste un document historique : il n'est plus
une référence à respecter, et il n'y a plus de « décision développeur » à noter
dans ce fichier ni d'écart à lui présenter.

Pour Claude Code :
- Face à un choix, décider avec bon sens et proposer un avis argumenté plutôt
  que de bloquer ou de tout demander.
- Ce fichier décrit l'état du projet et la façon de travailler, pas son
  historique. Le détail de chaque module est dans `docs/` (un fichier par sujet,
  liste dans `docs/README.md`, éléments restants dans `docs/a-faire.md`).
- Les garde-fous de la section « Ce que Claude Code ne doit jamais faire sans
  confirmation explicite » restent en vigueur.

## Périmètre
Lot 1 terminé. Lot 2 (Coaching payant) développé selon
`docs/coaching-cahier-des-charges.md` (détail : `docs/coaching.md`), ouvert à tous (pas de
bêta privée : les essais se font sur l'environnement de recette, cf.
`docs/deploiement-vps.md`). Ne pas développer le
Lot 3 (Merchandising) sans demande explicite d'Erwann : son entrée reste masquée
(`hidden: true`).

## Stack technique
- Frontend : React + Vite + TypeScript (animations GSAP isolées dans
  `frontend/src/lib/motion.ts`)
- Backend : Python + FastAPI (Pillow pour le traitement des images importées)
- Base de données : PostgreSQL
- Orchestration : Docker Compose (dev et prod)
- Hébergement : VPS OVH, sans dépendance à un service propriétaire de type
  Vercel/Render. PostgreSQL tourne en conteneur sur le VPS (sauvegardes de la production et
  de la recette par cron sur le VPS, rapatriées chaque jour sur le poste d'Erwann :
  `docs/sauvegardes.md`), Caddy
  fait office de reverse proxy avec HTTPS automatique. Guide :
  `docs/deploiement-vps.md`. Environnement de recette sur un sous-domaine du même
  VPS (copie indépendante, Stripe en mode test, Riot et Twitch coupés) :
  `docs/recette.md`.

## Modules
Accueil, Compte / Paramètres, Classement SoloQ, Équipes, Actualités (avec
likes et contributions de la communauté), Events, Partenaires, Créateurs,
Recrutement, Coaching payant (Lot 2), Espace d'administration (rôles et permissions,
journal d'audit), pages légales, bot Discord du classement, SEO. Chacun a son fichier dans
`docs/` : `joueurs-riot.md`, `equipes.md`, `evenements.md`,
`createurs-twitch.md`, `organigramme.md`, `discord-classement.md`, `roles-administration.md`,
`journal-audit.md`, `actualites-notes-contributions.md`,
`notifications-recrutement.md`, `annonce-actualites-discord.md`, `legal.md`, `seo.md`, `refonte-da-saison-1.md`,
`coaching.md`.

## Contraintes d'architecture critiques

1. **Riot : pas de worker séparé, un seul processus backend.** C'est le backend
   FastAPI qui met à jour le classement via une fonction de rafraîchissement
   unique (`app/services/riot_refresh.py`). Les pages ne lisent que la base :
   aucun appel Riot au rendu, et jamais depuis le frontend. Déclenchement par le
   bouton « Actualiser mon classement » (exécution en arrière-plan) et par des
   tâches périodiques lancées dans le `lifespan` FastAPI (`RIOT_SYNC_*` pour le
   classement, `RIOT_LIVE_SYNC_*` pour l'onglet « En ce moment »).
   **Tout** appel Riot passe par `app/services/riot_api.py`, la file
   `app/services/riot_queue.py` et le limiteur centralisé
   `app/core/rate_limiter.py` : aucun appel ne doit contourner ce limiteur. Le
   limiteur étant propre à chaque processus, ne jamais faire tourner
   `app/cli/riot_sync.py` en même temps que la tâche périodique. Clé API dans
   `RIOT_API_KEY`, jamais en dur. Pas d'APScheduler, Celery, Redis… sans
   confirmation. Budget d'appels et exploitation : `docs/joueurs-riot.md`.

2. **Disclaimer légal Riot** en pied de page de toutes les pages : texte exact
   dans `docs/riot-legal-disclaimer.txt`.

3. **Statut live Twitch** via EventSub (webhooks), jamais par polling actif.
   Un identifiant de chaîne publique suffit. Twitch est la seule plateforme
   suivie en live. Détail : `docs/createurs-twitch.md`.

4. **CMS minimal** : pas de menu dynamique ni de CMS headless complet. Actualités
   et événements ont chacun leur modèle ; partenaires et créateurs sont de
   simples listes (nom, logo/avatar, lien, présentation FR/EN, visibilité).

5. **Comptes et RGPD** : email/mot de passe ou Discord OAuth, via un bouton
   unique de connexion (le backend découvre au retour de Discord s'il faut créer
   le compte, avec confirmation RGPD explicite, `app/api/auth.py`). Mot de passe
   hashé, consentement explicite, modèle de données prêt pour l'export et la
   suppression (`deletion_requested_at`, pas encore construits). Toute nouvelle
   collecte de données ou tout traceur doit mettre à jour les textes légaux
   (`frontend/src/legal/documents.ts`) et `LEGAL_VERSION` / `TERMS_VERSION`.

6. **Recrutement → Créateurs** : une candidature « Créateur » validée alimente
   directement la table de la page Créateurs (pas de double saisie).

7. **Palette DA** : fond blanc, texte et traits noirs, touche discrète de rouge
   profond (encre de chine). Variables CSS centralisées dans
   `frontend/src/styles/theme.css`, composants dans `styles/da.css` : ne pas
   coder de couleurs en dur ailleurs. Victoire/défaite en doré
   (`--color-accent-gold`) / rouge encre (`--color-accent-red`), pas de bleu.

8. **Joueurs, équipes et comptes Riot : trois notions distinctes.** Un joueur
   (`players`) est une personne (aucune donnée d'état civil). Un compte Riot
   (`riot_accounts`) est un compte de jeu, rattaché ou non à un joueur. Ne pas
   les fusionner : un joueur peut avoir plusieurs comptes et n'apparaît qu'une
   fois sur la page Équipes. Les rangs de toutes les files sont enregistrés
   (`riot_ranks`), le classement du site n'affiche que la SoloQ. L'historique et
   les parties en cours ne conservent que les données de NOS comptes, jamais
   celles des autres participants (RGPD).

9. **Bot Discord du classement** (`/lier`, `/delier`, `/rang`, `/classement`) :
   Interactions Endpoint HTTP, pas de connexion gateway. Lier/délier passe par
   les mêmes fonctions que la page `/compte` (`source = 'bot'` ou `'site'`), avec
   un plafond de comptes self-service partagé entre les deux canaux. Un compte
   rattaché par un administrateur (`source = 'admin'`) n'est jamais retirable
   par la personne. Détail : `docs/discord-classement.md`.

10. **Rôles d'administration** définis en code (`app/core/permissions.py`).
    `ADMIN_DISCORD_IDS` désigne les administrateurs principaux, seuls à nommer ou
    retirer d'autres administrateurs. Les modifications de modération sont
    journalisées (`audit_logs`, purge à 12 mois). Détail :
    `docs/roles-administration.md`, `docs/journal-audit.md`.

11. **Coaching payant (Stripe Connect)** : Stripe uniquement par l'API REST avec `httpx`
    (`app/services/coaching_stripe_api.py`, en-tête `Stripe-Version` sur chaque appel),
    jamais de SDK. Comptes connectés créés avec les propriétés `controller` (frais payés
    par la plateforme), paiement direct sur le compte du coach, commission en
    `application_fee_amount`. Montants en centimes copiés sur la séance. Webhook Connect
    unique, signé et idempotent (`stripe_events`). Tâche périodique dans le `lifespan`.
    Réponses publiques sans `discord_private`, `visio_url`, `siret`, `stripe_account_id`,
    identité des réservants ni date de naissance. Détail : `docs/coaching.md`.

## Conventions de code
- Commits : Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`,
  `refactor:`, `test:`)
- Branches : `feature/<nom>`, `fix/<nom>`
- Workflow par développement : chaque développement demandé se fait sur une
  nouvelle branche créée depuis `dev` (à jour), puis une pull request vers
  `dev` est ouverte quand le développement est terminé. Les correctifs et
  ajustements demandés ensuite, jusqu'à la version souhaitée, sont poussés sur
  la même branche pour alimenter et mettre à jour la même PR (pas de nouvelle
  branche ni de nouvelle PR), jusqu'au merge par Erwann. Ne jamais merger soi-même.
- Branches longues : `dev` est déployée automatiquement sur la recette
  (`.github/workflows/deploy-recette.yml`), `main` sur la production
  (`.github/workflows/deploy.yml`). Erwann fait passer `dev` dans `main` une
  fois la recette validée.
- Backend : formaté avec `ruff`, type hints obligatoires sur les fonctions
  publiques
- Frontend : `eslint` + TypeScript strict
- Ponctuation : **jamais de tiret cadratin** (le long tiret, U+2014, que les
  LLM sèment partout) nulle part dans la codebase : code, commentaires, textes
  de l'interface, documentation, liens, messages de commit et de PR, y compris
  dans ce fichier. Utiliser un trait d'union simple (`-`), une virgule, deux
  points, des parenthèses ou un pipe (`|`) selon le cas. Pour une incise,
  préférer les virgules ou les parenthèses à deux traits d'union. Vérification :
  `git grep -nI -P '\x{2014}'` ne doit rien renvoyer (les documents Word du
  dossier `docs/`, binaires, sont hors périmètre).
- Auteur des commits : Erwann Lesech <lesech.erwann@gmail.com> -
  uniquement. Ne jamais ajouter Claude comme co-auteur ou collaborateur
  (pas de ligne `Co-Authored-By: Claude`, pas de mention « Generated
  with Claude Code », ni aucune variante similaire) dans les messages
  de commit ou les descriptions de pull request.

## Ce que Claude Code ne doit jamais faire sans confirmation explicite
- Ajouter une dépendance ou un flux de paiement (Stripe, etc.)
- Modifier `docker-compose.yml` d'une manière qui impacterait un
  déploiement de production existant
- Committer un fichier `.env` réel ou toute clé/secret en clair
