#!/usr/bin/env bash
set -euo pipefail

# Sauvegarde indépendante de la base PostgreSQL managée (OVH), en complément
# des sauvegardes automatiques du service managé lui-même — cf.
# docs/deploiement-vps.md, section « Sauvegardes ». Ne rien installer sur
# l'hôte : on réutilise l'image postgres officielle (déjà utilisée par
# docker-compose.yml en développement) juste pour son pg_dump/pg_restore.
#
# Usage : ./backup-postgres.sh
# Variables : BACKUP_DIR (défaut /var/backups/le-cercle), BACKUP_KEEP_DAYS
# (défaut 14). Lit DATABASE_URL dans le .env du projet.

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$APP_DIR/.env"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/le-cercle}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
STAMP="$(date -u +%Y%m%d-%H%M%S)"

if [ ! -f "$ENV_FILE" ]; then
  echo "Fichier .env introuvable : $ENV_FILE" >&2
  exit 1
fi

# shellcheck disable=SC1090
set -a; source "$ENV_FILE"; set +a

if [ -z "${DATABASE_URL:-}" ]; then
  echo "DATABASE_URL manquant dans $ENV_FILE" >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"

OUT_FILE="$BACKUP_DIR/le-cercle-$STAMP.dump"

# --format=custom : compressé nativement, restaurable en tout ou en partie
# avec pg_restore (contrairement à un simple export SQL texte).
docker run --rm postgres:16-alpine \
  pg_dump --no-owner --format=custom "$DATABASE_URL" > "$OUT_FILE"

find "$BACKUP_DIR" -name "le-cercle-*.dump" -mtime "+$KEEP_DAYS" -delete

echo "Sauvegarde écrite : $OUT_FILE"
