#!/usr/bin/env bash
# Restaure un dump dans une base CIBLE (jamais la base courante sans decision explicite).
# Usage : infra/restore.sh fichier.dump nom_base_cible
set -euo pipefail
DUMP="$1"; TARGET="$2"
docker compose exec -T postgres psql -U "${POSTGRES_USER:-av}" -d postgres -c "DROP DATABASE IF EXISTS \"$TARGET\"" -c "CREATE DATABASE \"$TARGET\""
docker compose exec -T postgres pg_restore -U "${POSTGRES_USER:-av}" -d "$TARGET" --no-owner < "$DUMP"
echo "Restauration terminee dans $TARGET"
