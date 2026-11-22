#!/usr/bin/env bash
# Restauration d'une sauvegarde chiffree dans la base « cartefidelite ».  Usage : restore.sh /opt/cartefidelite/backups/<fichier>.enc
# ATTENTION : remplace le contenu de la base. Faire d'abord une sauvegarde fraiche (backup.sh).
set -euo pipefail
FILE=${1:?fichier de sauvegarde requis}
KEY=/opt/cartefidelite/secrets/backup.key
[ -f "$FILE" ] || { echo "introuvable : $FILE" >&2; exit 1; }
read -r -p "Restaurer $FILE dans la base cartefidelite (le contenu actuel sera remplace) ? tapez RESTAURER : " ok
[ "$ok" = "RESTAURER" ] || { echo "annule"; exit 1; }
openssl enc -d -aes-256-cbc -pbkdf2 -pass "file:$KEY" -in "$FILE" | gunzip | docker exec -i cartefidelite-postgres-1 psql -U cf -d cartefidelite -v ON_ERROR_STOP=1 -q
echo "Restauration terminee."
