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
