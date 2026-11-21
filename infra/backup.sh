#!/usr/bin/env bash
# Sauvegarde logique complete (cartes, operations, cadeaux, droits) du conteneur postgres du docker-compose.
# Usage : infra/backup.sh [fichier_sortie]   (chiffrer ensuite le fichier : voir docs/DEPLOY_RUNBOOK.md)
set -euo pipefail
OUT="${1:-backup-$(date -u +%Y%m%dT%H%M%SZ).dump}"
docker compose exec -T postgres pg_dump -U "${POSTGRES_USER:-av}" -Fc "${POSTGRES_DB:-av_dev}" > "$OUT"
echo "Sauvegarde ecrite : $OUT ($(wc -c < "$OUT") octets)"
