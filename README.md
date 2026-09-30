# Le Cercle — Site web officiel

Site web de la structure esport **Le Cercle** : vitrine, classement SoloQ
communautaire, actualités, partenaires, créateurs et recrutement.

## Statut

En développement — Lot 1 (voir `docs/`). Développé sans attendre le
retour final du client sur les points encore ouverts (voir `CLAUDE.md`).

## Stack technique

- Frontend : React + Vite + TypeScript, Tailwind CSS + composants Radix/shadcn
- Backend : Python + FastAPI
- Base de données : PostgreSQL
- Orchestration : Docker Compose

## Démarrage rapide

```bash
cp .env.example .env
docker compose up --build
```

- Frontend : http://localhost:5173
- Backend (Swagger) : http://localhost:8000/docs

## Base de données

Au démarrage, le backend complète la base : il crée les tables et les
colonnes manquantes, sans jamais toucher à ce qui existe déjà. Le schéma est
décrit dans `backend/app/db/schema.py` (aligné sur
`docs/Mapping_BDD_Le_Cercle_v1.1.xlsx`) et appliqué par
`backend/app/db/init_db.py`.

```bash
docker compose exec backend python -m app.db.init_db   # lancement manuel
```

- Désactivation : `DB_AUTO_INIT=false` dans `.env`.
- Limite : une colonne déjà créée n'est ni modifiée (type, contrainte, nom)
  ni supprimée par ce mécanisme — ces changements se font en SQL manuel.
- Nettoyage pour les tests : `backend/app/db/clean_db.py` (code entièrement
  commenté, voir les instructions en tête de fichier).

### Réinitialiser la base (développement)

Comme une colonne existante n'est jamais modifiée, un changement de ce type
(colonne supprimée, type ou contrainte modifiés) demande de repartir d'une
base vide. Le backend signale les anciennes colonnes dans ses logs.

Supprimer seulement les tables (la liste est dans `backend/app/db/schema.py`),
puis laisser le backend les recréer :

```bash
docker compose exec db psql -U le_cercle -d le_cercle -c "DROP TABLE IF EXISTS applications, creators, partners, posts, riot_accounts, users CASCADE;"
docker compose restart backend
```

Cas particulier, **liste des rôles du recrutement élargie** (9 rôles au lieu de 4) :
une base créée avant ce changement garde l'ancienne contrainte sur
`applications.role_sought`, et « Coach » y serait refusé. Sans perdre de
données, remplacer seulement cette contrainte :

```bash
docker compose exec db psql -U le_cercle -d le_cercle -c "
ALTER TABLE applications DROP CONSTRAINT applications_role_sought_check;
ALTER TABLE applications ADD CONSTRAINT applications_role_sought_check CHECK (role_sought IN
  ('player','coach','analyst','manager','staff','community_manager','creator','design_video','other'));"
```

Ou tout réinitialiser, y compris le volume PostgreSQL de ce projet :

```bash
docker compose down -v
docker compose up --build
```

## Connexion Discord et administration

La connexion se fait uniquement avec Discord (OAuth2, scope `identify` : ni
email ni mot de passe). La page `/connexion` propose « Se connecter » et
« Créer un compte » (cette dernière exige d'accepter les conditions, ce qui
renseigne `users.terms_accepted_at`). La session est un cookie HttpOnly.

1. Créer une application sur https://discord.com/developers/applications, puis
   dans **OAuth2** ajouter l'adresse de retour
   `http://localhost:5173/api/auth/discord/callback` (en production :
   `https://<domaine>/api/auth/discord/callback`).
2. Renseigner dans `.env` : `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`,
   `DISCORD_REDIRECT_URI` et `VITE_API_PROXY_TARGET=http://backend:8000`.
3. Devenir administrateur : mettre son identifiant Discord (mode développeur
   de Discord > clic droit sur son profil > « Copier l'identifiant ») dans
   `ADMIN_DISCORD_IDS`. Ces « administrateurs principaux » le sont en
   permanence (non révocables) et nomment ensuite les autres administrateurs
   depuis l'administration → Permissions, sans toucher au `.env`.

L'espace d'administration (`/admin`, actualités uniquement pour l'instant) est
réservé aux comptes administrateurs : l'API refuse tout autre appel
(401 sans connexion, 403 pour un simple membre).

Les actualités ont un format (article ou vidéo), un auteur, une date de
publication (brouillon = pas de date ; date future = programmée). Images et
vidéos sont des liens (YouTube, Vimeo et Twitch sont lus directement sur le
site, après un clic) ; le texte est en Markdown léger, sans HTML brut.

## Recrutement

La page `/recrutement` est un formulaire public (aucun compte requis) : rôle
visé (joueur, coach, analyste, manager, staff, community manager, créateur,
design & vidéo, autre), pseudo, contact, motivation et un lien adapté au rôle
(OP.GG obligatoire pour un joueur, chaîne pour un créateur). Le formulaire est
bilingue FR/EN et protégé contre le spam (champ piège, plafonds par heure).

Chaque candidature est enregistrée dans `applications`, puis signalée à
l'équipe **sur un salon Discord privé par un bot du Cercle** et **par email**.
Les deux canaux sont facultatifs et indépendants : voir
[`docs/notifications-recrutement.md`](docs/notifications-recrutement.md) pour
créer le bot pas à pas et configurer l'envoi d'emails (variables `DISCORD_BOT_*`,
`DISCORD_RECRUITMENT_*`, `SMTP_*`, `RECRUITMENT_EMAIL_TO` dans `.env`).

Les rôles sont définis à un seul endroit par côté : `APPLICATION_ROLES`
(`backend/app/models/application.py`) et `ROLE_KEYS`
(`frontend/src/data/recruitment.ts`). Une candidature non acceptée est
supprimée au bout de `APPLICATION_RETENTION_DAYS` jours (365 par défaut).
La liste des candidatures dans l'espace d'administration n'est pas encore faite.
Avant l'ouverture au public (adresse mail du Cercle, DNS, checklist) :
[`docs/mise-en-production-recrutement.md`](docs/mise-en-production-recrutement.md).

## Joueurs, équipes et classement SoloQ

Les mêmes données servent la **présentation des équipes** (une fiche par
joueur : poste, avatar, pays, présentation FR/EN, réseaux) et le **classement
SoloQ** (une ligne par compte Riot : palier, LP, victoires/défaites, série en
cours, 5 derniers champions, badge « en jeu »). Un joueur est une personne
(`players`), un compte Riot est un compte de jeu (`riot_accounts`) : un joueur
peut en avoir plusieurs, et un compte peut n'appartenir à personne — c'est le
cas des membres de la communauté présents au seul classement.

Le site ne parle **jamais** à Riot : il lit la base, remplie par le backend
(DAT §3.3). Une seule fonction de rafraîchissement, une file d'attente qui ne
traite qu'une demande à la fois, et un limiteur de débit central par lequel
passe chaque appel — il fait attendre plutôt que refuser, d'où des
synchronisations de plusieurs minutes avec une clé de développement.

```bash
docker compose exec backend python -m app.cli.riot_sync status
docker compose exec backend python -m app.cli.riot_sync add "Pseudo#EUW" --player R-One --main
docker compose exec backend python -m app.cli.riot_sync sync --all
```

La tâche périodique du backend est livrée **désactivée**
(`RIOT_SYNC_ENABLED=false`) : une clé de développement expire toutes les 24
heures, le bouton du site et le script suffisent en attendant la clé
Production. Rythme, coût en appels, API et décisions à valider :
[`docs/joueurs-riot.md`](docs/joueurs-riot.md).

## Structure du dépôt

```
.
├── backend/    API FastAPI (dont le rafraîchissement du classement Riot)
├── frontend/   Application React
├── docs/       Documents de cadrage (DAT, roadmap, annexes)
└── docker-compose.yml
```

## Documentation

Le cadrage fonctionnel et technique complet est dans `docs/` (Document
d'Architecture Technique). Toute décision de développement doit s'y
référer — voir aussi `CLAUDE.md` pour le contexte destiné aux sessions
Claude Code.

## Licence

Voir [LICENSE](./LICENSE) — projet propriétaire, tous droits réservés
(à ajuster selon le contrat de prestation, voir note dans le fichier).

## Auteur

Erwann « R-One » Lesech — développeur indépendant
