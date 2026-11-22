#!/usr/bin/env bash
# Sauvegarde quotidienne chiffree de la base « cartefidelite » (VPS). Executee par cron (voir cartefidelite-backup.cron).
# - pg_dump dans le conteneur postgres (aucun port expose), compresse puis chiffre (AES-256, cle dans /opt/cartefidelite/secrets/backup.key)
# - conserve 14 jours ; refuse d'ecrire un fichier vide ; ne touche a aucune autre application.
set -euo pipefail
BASE=/opt/cartefidelite
OUT="$BASE/backups"
KEY="$BASE/secrets/backup.key"
KEEP_DAYS=${KEEP_DAYS:-14}
mkdir -p "$OUT"; chmod 700 "$OUT"
STAMP=$(date +%Y%m%d-%H%M%S)
FILE="$OUT/cartefidelite-$STAMP.sql.gz.enc"
docker exec cartefidelite-postgres-1 pg_dump -U cf -d cartefidelite --no-owner --clean --if-exists \
  | gzip -9 \
  | openssl enc -aes-256-cbc -pbkdf2 -salt -pass "file:$KEY" -out "$FILE"
[ -s "$FILE" ] || { echo "sauvegarde vide : abandon" >&2; rm -f "$FILE"; exit 1; }
chmod 600 "$FILE"
find "$OUT" -name 'cartefidelite-*.sql.gz.enc' -mtime +"$KEEP_DAYS" -delete
echo "OK $FILE ($(du -h "$FILE" | cut -f1))"
