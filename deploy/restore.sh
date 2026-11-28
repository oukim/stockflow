#!/usr/bin/env bash
# Restauration d'une sauvegarde créée par backup.sh : la base, les photos, ou les deux.
#
#   ./restore.sh          (menu : quoi restaurer, quelle sauvegarde ; la plus récente par défaut)
#
# ATTENTION : remplace les données actuelles par celles de la sauvegarde choisie.
# Une sauvegarde de sécurité de l'état actuel est faite juste avant (backup.sh).
# L'application est indisponible pendant la restauration (quelques secondes à quelques minutes).
set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKUP_DIR="${BACKUP_DIR:-/home/deploy/backups}"
compose() { docker compose --project-directory "$DEPLOY_DIR" -f "$DEPLOY_DIR/docker-compose.prod.yml" "$@"; }

# Fait choisir un fichier parmi les sauvegardes correspondant au motif (plus récente en premier).
choose_file() {  # $1 = motif, $2 = libellé
  local files choice
  mapfile -t files < <(ls -1t "$BACKUP_DIR"/$1 2>/dev/null | head -n 15)
  if [ "${#files[@]}" -eq 0 ]; then
    echo "Aucune sauvegarde de $2 dans $BACKUP_DIR." >&2
    exit 1
  fi
  echo "Sauvegardes de $2 disponibles (la plus récente en premier) :" >&2
  for i in "${!files[@]}"; do
    printf '  %2d) %s (%s)\n' $((i + 1)) "$(basename "${files[$i]}")" "$(du -h "${files[$i]}" | cut -f1)" >&2
  done
  read -r -p "Numéro de la sauvegarde [1] : " choice
  choice=${choice:-1}
  if ! [[ "$choice" =~ ^[0-9]+$ ]] || [ "$choice" -lt 1 ] || [ "$choice" -gt "${#files[@]}" ]; then
    echo "Choix invalide." >&2
    exit 1
  fi
  echo "${files[$((choice - 1))]}"
}

echo "Que voulez-vous restaurer ?"
echo "  1) la base de données (produits, commandes, comptes…)"
echo "  2) les photos des produits"
echo "  3) les deux"
read -r -p "Votre choix [1-3] : " what
case "$what" in
  1) restore_db=1; restore_media=0 ;;
  2) restore_db=0; restore_media=1 ;;
  3) restore_db=1; restore_media=1 ;;
  *) echo "Choix invalide." >&2; exit 1 ;;
esac

db_file=""; media_file=""
[ "$restore_db" = 1 ] && db_file=$(choose_file 'db-*.dump' "la base")
[ "$restore_media" = 1 ] && media_file=$(choose_file 'media-*.tar.gz' "photos")

# Fichiers lisibles ? Vérifié avant de toucher à quoi que ce soit.
if [ -n "$db_file" ] && ! compose exec -T db pg_restore --list < "$db_file" > /dev/null; then
  echo "Sauvegarde de la base illisible ou incomplète : $(basename "$db_file"). Rien n'a été modifié." >&2
  exit 1
fi
if [ -n "$media_file" ] && ! gzip -t "$media_file"; then
  echo "Archive de photos illisible : $(basename "$media_file"). Rien n'a été modifié." >&2
  exit 1
fi

echo
echo "Les données actuelles vont être REMPLACÉES par :"
[ -n "$db_file" ] && echo "  base   : $(basename "$db_file")"
[ -n "$media_file" ] && echo "  photos : $(basename "$media_file")"
read -r -p "Tapez RESTAURER pour confirmer : " confirm
[ "$confirm" = "RESTAURER" ] || { echo "Annulé : rien n'a été modifié."; exit 1; }

echo "Sauvegarde de sécurité de l'état actuel…"
if ! "$DEPLOY_DIR/backup.sh"; then
  read -r -p "La sauvegarde de sécurité a échoué. Continuer quand même ? (oui/non) : " go_on
  [ "$go_on" = "oui" ] || { echo "Annulé : rien n'a été modifié."; exit 1; }
fi

echo "Arrêt de l'API…"
compose stop api
# En cas d'erreur, l'API est quand même redémarrée.
trap 'echo "Redémarrage de l API…"; compose start api >/dev/null || true' EXIT

if [ -n "$db_file" ]; then
  echo "Restauration de la base depuis $(basename "$db_file")…"
  # --single-transaction : tout ou rien, la base n'est jamais laissée à moitié restaurée.
  compose exec -T db sh -c 'pg_restore --clean --if-exists --no-owner --no-privileges --single-transaction --exit-on-error -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
    < "$db_file"
  echo "  Base restaurée."
fi

if [ -n "$media_file" ]; then
  echo "Restauration des photos depuis $(basename "$media_file")…"
  compose run --rm --no-deps -T api sh -c 'find /app/media -mindepth 1 -delete && tar -xzf - -C /app/media' \
    < "$media_file"
  echo "  Photos restaurées."
fi

trap - EXIT
echo "Redémarrage de l'API (migrations appliquées si besoin)…"
compose start api
echo "Restauration terminée. Vérifiez l'application dans le navigateur."
