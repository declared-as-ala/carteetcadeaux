#!/usr/bin/env bash
# Deploiement d'une nouvelle version de carteetcadeaux.com SANS perte de donnees.
#  1. sauvegarde complete (pg_dump format custom + sources + images actuelles retaguees « :rollback ») ;
#  2. comptage des donnees critiques AVANT ;
#  3. nouvelles sources (archive deja copiee dans /srv/carteetcadeaux/release.tgz), build des images ;
#  4. migration (prisma migrate deploy : uniquement additive) puis redemarrage de cc-api et cc-web SEULEMENT ;
#  5. verification sante + comptages APRES (doivent etre >= AVANT) ; sinon retour automatique a la version stable.
# Ne touche a aucun autre conteneur du serveur (postgres, fr-web, tn-web, proxy).
set -euo pipefail
cd /srv/carteetcadeaux
TS=$(date +%Y%m%d-%H%M%S)
BK=/srv/backups/carteetcadeaux/release-$TS
mkdir -p "$BK"
set -a; . ./.env; set +a
PG="docker exec carteetcadeaux-postgres"
DBU=$(docker exec carteetcadeaux-postgres printenv POSTGRES_USER)
DBN=$(docker exec carteetcadeaux-postgres printenv POSTGRES_DB)
count() { $PG psql -U "$DBU" -d "$DBN" -Atc "SELECT (SELECT count(*) FROM users)||' '||(SELECT count(*) FROM merchants)||' '||(SELECT count(*) FROM loyalty_cards)||' '||(SELECT count(*) FROM loyalty_operations)||' '||(SELECT count(*) FROM rewards)||' '||(SELECT coalesce(sum(stamp_count),0) FROM loyalty_cards)"; }

echo "== 1. Sauvegarde complete -> $BK"
$PG pg_dump -U "$DBU" -d "$DBN" -Fc > "$BK/db.dump"
docker exec -i carteetcadeaux-postgres pg_restore -l < "$BK/db.dump" > /dev/null && echo "dump verifie ($(du -h "$BK/db.dump" | cut -f1))"
tar -czf "$BK/src.tgz" src compose.yml
docker tag carteetcadeaux-api:latest carteetcadeaux-api:rollback
docker tag carteetcadeaux-web:latest carteetcadeaux-web:rollback
BEFORE=$(count); echo "AVANT  (users merchants cards ops rewards stamps) : $BEFORE" | tee "$BK/counts.txt"

rollback() {
  echo "!! ECHEC : retour a la version stable"
  docker tag carteetcadeaux-api:rollback carteetcadeaux-api:latest
  docker tag carteetcadeaux-web:rollback carteetcadeaux-web:latest
  rm -rf src && tar -xzf "$BK/src.tgz"
  docker compose up -d --no-deps --no-build cc-api cc-web
  echo "Version stable restauree (la migration additive reste compatible avec l'ancien code). Dump : $BK/db.dump"
  exit 1
}
trap rollback ERR

echo "== 2. Nouvelles sources"
rm -rf src.new && mkdir src.new && tar -xzf release.tgz -C src.new
find src.new -type f \( -name '*.sh' -o -name '*.ts' -o -name '*.tsx' -o -name '*.json' -o -name '*.prisma' -o -name '*.sql' -o -name 'Dockerfile' \) -exec sed -i 's/\r$//' {} +
rm -rf src.prev && mv src src.prev && mv src.new src

echo "== 3. Build"
# Construction sequentielle (memoire partagee avec les autres sites du serveur).
# Jusqu a 3 essais (polices Google telechargees au build : aleas reseau). Journal complet conserve.
build() { for i in 1 2 3; do docker compose build "$1" > "$BK/build-$1-$i.log" 2>&1 && { tail -1 "$BK/build-$1-$i.log"; return 0; }; echo "build $1 essai $i echoue"; grep -E "rror|Failed" "$BK/build-$1-$i.log" | tail -3; sleep 15; done; return 1; }
build cc-migrate
build cc-web

echo "== 4. Migration + redemarrage (cc-api, cc-web uniquement)"
docker compose run --rm --no-deps cc-migrate 2>&1 | tail -4
docker compose up -d --no-deps cc-api cc-web
for i in $(seq 1 60); do
  a=$(docker inspect -f '{{.State.Health.Status}}' carteetcadeaux-api); w=$(docker inspect -f '{{.State.Health.Status}}' carteetcadeaux-web)
  [ "$a" = healthy ] && [ "$w" = healthy ] && break; sleep 3
done
[ "$a" = healthy ] && [ "$w" = healthy ] || { echo "sante: api=$a web=$w"; false; }

echo "== 5. Verification des donnees"
AFTER=$(count); echo "APRES  (users merchants cards ops rewards stamps) : $AFTER" | tee -a "$BK/counts.txt"
read -r -a b <<< "$BEFORE"; read -r -a a2 <<< "$AFTER"
for i in 0 1 2 3 4; do [ "${a2[$i]}" -ge "${b[$i]}" ] || { echo "donnees manquantes (colonne $i)"; false; }; done
# Sans nouvelle operation pendant le deploiement, la somme des tampons doit etre strictement identique.
if [ "${a2[3]}" -eq "${b[3]}" ]; then [ "${a2[5]}" -eq "${b[5]}" ] || { echo "les soldes de tampons ont change !"; false; }; fi
trap - ERR
echo "OK : version deployee, aucune donnee perdue. Sauvegarde : $BK"
