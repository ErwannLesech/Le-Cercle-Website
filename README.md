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

Ou tout réinitialiser, y compris le volume PostgreSQL de ce projet :

```bash
docker compose down -v
docker compose up --build
```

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
