#!/usr/bin/env bash
# Deploiement / mise a jour sur le VPS (execute SUR le serveur, dans /opt/cartefidelite/src).
#   1) sauvegarde de la base avant toute migration   2) tag de l'image precedente (rollback)
#   3) build + migrations + redemarrage de CE projet uniquement   4) verification de sante ; retour arriere automatique si KO
set -euo pipefail
BASE=/opt/cartefidelite
cd "$BASE/src"
ENVF="$BASE/.env.production"
DC="docker compose -p cartefidelite -f infra/docker-compose.vps.yml --env-file $ENVF"

[ -f "$ENVF" ] || { echo "$ENVF manquant" >&2; exit 1; }
if docker ps --format '{{.Names}}' | grep -q '^cartefidelite-postgres-1$'; then
  "$BASE/backup.sh" || { echo "sauvegarde impossible : abandon" >&2; exit 1; }
fi
# Conserve les images actuelles comme point de retour.
for img in api web; do docker image inspect "cartefidelite-$img:latest" >/dev/null 2>&1 && docker tag "cartefidelite-$img:latest" "cartefidelite-$img:previous" || true; done

$DC build
$DC up -d
sleep 8
set -a; . "$ENVF"; set +a
API="http://127.0.0.1:${API_HOST_PORT:-4510}"
ok=0; for i in $(seq 1 30); do
  code=$(curl -s -o /dev/null -w '%{http_code}' "$API/v1/public/merchants/sante" || true)
  [ "$code" = "404" ] || [ "$code" = "200" ] && { ok=1; break; }; sleep 3
done
if [ "$ok" != "1" ]; then
  echo "API non saine apres deploiement : retour aux images precedentes" >&2
  for img in api web; do docker image inspect "cartefidelite-$img:previous" >/dev/null 2>&1 && docker tag "cartefidelite-$img:previous" "cartefidelite-$img:latest"; done
  $DC up -d --no-build
  exit 1
fi
echo "Deploiement OK."
