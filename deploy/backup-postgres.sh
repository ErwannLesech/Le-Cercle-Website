#!/usr/bin/env bash
set -euo pipefail

# Sauvegarde de la base PostgreSQL du conteneur "db" (docker-compose.prod.yml).
# Le VPS étant l'unique copie des données (pas de base managée en parallèle,
# cf. docs/deploiement-vps.md), ce script EST la sauvegarde, pas un simple
# complément : à descendre régulièrement hors du VPS (même document, section
# « Sauvegardes ») — un répertoire sur la même machine que la base ne protège
# de rien en cas de panne ou de perte du VPS.
#
# Usage : ./backup-postgres.sh
# Variables : BACKUP_DIR (défaut /var/backups/le-cercle), BACKUP_KEEP_DAYS
# (défaut 14). Lit POSTGRES_USER/POSTGRES_DB dans le .env du projet.

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$APP_DIR/.env"
COMPOSE_FILE="$APP_DIR/docker-compose.prod.yml"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/le-cercle}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
STAMP="$(date -u +%Y%m%d-%H%M%S)"

if [ ! -f "$ENV_FILE" ]; then
  echo "Fichier .env introuvable : $ENV_FILE" >&2
  exit 1
fi

# shellcheck disable=SC1090
set -a; source "$ENV_FILE"; set +a

if [ -z "${POSTGRES_USER:-}" ] || [ -z "${POSTGRES_DB:-}" ]; then
  echo "POSTGRES_USER/POSTGRES_DB manquants dans $ENV_FILE" >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"

OUT_FILE="$BACKUP_DIR/le-cercle-$STAMP.dump"

# --format=custom : compressé nativement, restaurable en tout ou en partie
# avec pg_restore. exec -T (pas de pseudo-TTY) : requis depuis un cron.
docker compose -f "$COMPOSE_FILE" exec -T db \
  pg_dump --no-owner --format=custom -U "$POSTGRES_USER" "$POSTGRES_DB" > "$OUT_FILE"

find "$BACKUP_DIR" -name "le-cercle-*.dump" -mtime "+$KEEP_DAYS" -delete

echo "Sauvegarde écrite : $OUT_FILE"
