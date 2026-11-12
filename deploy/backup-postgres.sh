#!/usr/bin/env bash
set -euo pipefail

# Sauvegarde de la base PostgreSQL du conteneur "db" d'un environnement
# (production ou recette). Le VPS étant l'unique copie des données (pas de base
# managée en parallèle, cf. docs/sauvegardes.md), ce script EST la sauvegarde :
# les dumps sont ensuite rapatriés hors du VPS par deploy/pull-backups.ps1 - un
# répertoire sur la même machine que la base ne protège de rien en cas de panne
# ou de perte du VPS.
#
# Usage : ./backup-postgres.sh [prod|recette]     (défaut : prod)
# Le script se lance depuis le dossier de l'environnement visé, dont il lit le
# .env (POSTGRES_USER/POSTGRES_DB) :
#   /home/deploy/Le-Cercle-Website/deploy/backup-postgres.sh prod
#   /home/deploy/Le-Cercle-Recette/deploy/backup-postgres.sh recette
#
# Variables : BACKUP_ROOT (défaut /var/backups/le-cercle, les dumps vont dans
# BACKUP_ROOT/<env>), BACKUP_KEEP_DAYS (défaut 14 en prod, 7 en recette).
#
# Écrit, pour chaque sauvegarde :
#   le-cercle-<env>-<horodatage>.dump         (pg_dump --format=custom)
#   le-cercle-<env>-<horodatage>.dump.sha256  (empreinte, vérifiée au rapatriement)
# L'empreinte est écrite AVANT que le dump ne prenne son nom définitif : un dump
# visible sans son .sha256 est une sauvegarde en cours, que le rapatriement
# ignore jusqu'au passage suivant.

ENV_NAME="${1:-prod}"
case "$ENV_NAME" in
  prod) COMPOSE_NAME="docker-compose.prod.yml"; DEFAULT_KEEP=14 ;;
  recette) COMPOSE_NAME="docker-compose.recette.yml"; DEFAULT_KEEP=7 ;;
  *)
    echo "Environnement inconnu : $ENV_NAME (attendu : prod ou recette)" >&2
    exit 1
    ;;
esac

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$APP_DIR/.env"
COMPOSE_FILE="$APP_DIR/$COMPOSE_NAME"
BACKUP_DIR="${BACKUP_ROOT:-/var/backups/le-cercle}/$ENV_NAME"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-$DEFAULT_KEEP}"
STAMP="$(date -u +%Y%m%d-%H%M%S)"

# Dumps et empreintes lisibles par le seul utilisateur qui lance le cron : ils
# contiennent toutes les données personnelles du site.
umask 077

if [ ! -f "$ENV_FILE" ]; then
  echo "Fichier .env introuvable : $ENV_FILE" >&2
  exit 1
fi
if [ ! -f "$COMPOSE_FILE" ]; then
  echo "Fichier Compose introuvable : $COMPOSE_FILE" >&2
  exit 1
fi

# Pas de « source » : le .env est fait pour Docker Compose, pas pour bash (une
# valeur avec <, >, ( ou des espaces non quotés casserait le script). On ne lit
# que les deux variables utiles.
read_env() {
  grep -E "^$1=" "$ENV_FILE" | tail -n1 | cut -d= -f2- | tr -d '\r' | sed -E 's/^"(.*)"$/\1/; s/^'"'"'(.*)'"'"'$/\1/'
}
POSTGRES_USER="$(read_env POSTGRES_USER)"
POSTGRES_DB="$(read_env POSTGRES_DB)"

if [ -z "${POSTGRES_USER:-}" ] || [ -z "${POSTGRES_DB:-}" ]; then
  echo "POSTGRES_USER/POSTGRES_DB manquants dans $ENV_FILE" >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"

BASE_NAME="le-cercle-$ENV_NAME-$STAMP.dump"
OUT_FILE="$BACKUP_DIR/$BASE_NAME"
TMP_FILE="$OUT_FILE.tmp"
trap 'rm -f "$TMP_FILE"' EXIT

# --format=custom : compressé nativement, restaurable en tout ou en partie
# avec pg_restore. exec -T (pas de pseudo-TTY) : requis depuis un cron.
docker compose -f "$COMPOSE_FILE" exec -T db \
  pg_dump --no-owner --format=custom -U "$POSTGRES_USER" "$POSTGRES_DB" > "$TMP_FILE"

# Contrôle de lecture : un dump tronqué ou vide ne doit jamais remplacer une
# bonne sauvegarde dans la rotation. pg_restore --list lit tout le sommaire
# sans rien restaurer.
if [ ! -s "$TMP_FILE" ] || ! docker compose -f "$COMPOSE_FILE" exec -T db \
  pg_restore --list < "$TMP_FILE" > /dev/null; then
  echo "Dump illisible, sauvegarde abandonnée : $TMP_FILE" >&2
  exit 1
fi

HASH="$(sha256sum < "$TMP_FILE" | cut -d' ' -f1)"
printf '%s  %s\n' "$HASH" "$BASE_NAME" > "$OUT_FILE.sha256"
mv "$TMP_FILE" "$OUT_FILE"

find "$BACKUP_DIR" -name "le-cercle-$ENV_NAME-*.dump" -mtime "+$KEEP_DAYS" -delete
# Empreintes orphelines (dump purgé ci-dessus ou sauvegarde interrompue).
for sum in "$BACKUP_DIR"/le-cercle-"$ENV_NAME"-*.dump.sha256; do
  [ -e "$sum" ] || continue
  [ -e "${sum%.sha256}" ] || rm -f "$sum"
done

echo "$(date -u +%FT%TZ) Sauvegarde $ENV_NAME écrite : $OUT_FILE ($(du -h "$OUT_FILE" | cut -f1))"
