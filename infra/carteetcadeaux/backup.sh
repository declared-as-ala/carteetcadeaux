#!/usr/bin/env bash
# Sauvegarde quotidienne de la base Carte et Cadeaux (les logos sont stockes en base : la base suffit).
# Ne touche qu'a /srv/backups/carteetcadeaux et au conteneur carteetcadeaux-postgres. Retention : 7 jours.
set -euo pipefail
OUT=/srv/backups/carteetcadeaux
mkdir -p "$OUT"; chmod 700 "$OUT"
F="$OUT/carteetcadeaux-$(date +%Y%m%d-%H%M%S).sql.gz"
docker exec carteetcadeaux-postgres pg_dump -U cc -d carteetcadeaux --no-owner --clean --if-exists | gzip -9 > "$F.tmp"
[ -s "$F.tmp" ] || { echo "sauvegarde vide : abandon" >&2; rm -f "$F.tmp"; exit 1; }
gzip -t "$F.tmp" && mv "$F.tmp" "$F" && chmod 600 "$F"
find "$OUT" -name 'carteetcadeaux-*.sql.gz' -mtime +7 -delete
echo "OK $F ($(du -h "$F" | cut -f1))"
# Restauration : gunzip -c <fichier> | docker exec -i carteetcadeaux-postgres psql -U cc -d carteetcadeaux
