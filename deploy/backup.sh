#!/usr/bin/env bash
# Sauvegarde de production : base PostgreSQL + photos des produits, datées, conservées 14 jours.
#
#   ./backup.sh                 (depuis n'importe quel dossier : le script retrouve deploy/)
#
# Crée dans BACKUP_DIR (défaut : /home/deploy/backups) :
#   db-AAAA-MM-JJ_HHMMSS.dump        pg_dump au format compressé de PostgreSQL (restaurable avec restore.sh)
#   media-AAAA-MM-JJ_HHMMSS.tar.gz   contenu du volume des photos
# puis supprime les sauvegardes de plus de BACKUP_KEEP_DAYS jours (défaut : 14).
#
# Tous les jours à 3 h (crontab -e de l'utilisateur deploy) :
#   0 3 * * * /home/deploy/stockflow/deploy/backup.sh >> /home/deploy/backups/backup.log 2>&1
set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKUP_DIR="${BACKUP_DIR:-/home/deploy/backups}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
compose() { docker compose --project-directory "$DEPLOY_DIR" -f "$DEPLOY_DIR/docker-compose.prod.yml" "$@"; }

umask 077  # sauvegardes lisibles par le seul propriétaire : elles contiennent toutes les données
mkdir -p "$BACKUP_DIR"
stamp=$(date +%Y-%m-%d_%H%M%S)
db_file="$BACKUP_DIR/db-$stamp.dump"
media_file="$BACKUP_DIR/media-$stamp.tar.gz"
# Fichiers temporaires « .part » : jamais de sauvegarde tronquée si une étape échoue.
trap 'rm -f "$db_file.part" "$media_file.part"' EXIT

echo "[$(date '+%F %T')] Sauvegarde de la base…"
compose exec -T db sh -c 'pg_dump --format=custom --compress=9 --no-owner --no-privileges -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
  > "$db_file.part"
mv "$db_file.part" "$db_file"
echo "  $db_file ($(du -h "$db_file" | cut -f1))"

echo "[$(date '+%F %T')] Sauvegarde des photos…"
compose exec -T api tar -czf - -C /app/media . > "$media_file.part"
mv "$media_file.part" "$media_file"
echo "  $media_file ($(du -h "$media_file" | cut -f1))"

# Rotation : suppression des sauvegardes de plus de KEEP_DAYS jours
find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'db-*.dump' -o -name 'media-*.tar.gz' \) -mtime +"$KEEP_DAYS" \
  -print -delete | sed 's/^/  Ancienne sauvegarde supprimée : /'

echo "[$(date '+%F %T')] Sauvegarde terminée. Pensez à copier $BACKUP_DIR hors du serveur."
