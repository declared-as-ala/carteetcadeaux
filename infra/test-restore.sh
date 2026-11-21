#!/usr/bin/env bash
# T15 : sauvegarde puis restauration complete ; compare empreintes de cartes, operations, cadeaux, droits.
set -euo pipefail
cd "$(dirname "$0")/.."
SRC="${POSTGRES_DB:-av_dev}"; U="${POSTGRES_USER:-av}"; DUMP="$(mktemp -u).dump"
infra/backup.sh "$DUMP"
infra/restore.sh "$DUMP" av_restore_check
q() { docker compose exec -T postgres psql -U "$U" -d "$1" -At -c "$2"; }
FP="SELECT 'cards='||(SELECT count(*) FROM loyalty_cards)||' ops='||(SELECT count(*) FROM loyalty_operations)||' rewards='||(SELECT count(*) FROM rewards)||' memberships='||(SELECT count(*) FROM merchant_memberships)||' stamps='||(SELECT coalesce(sum(stamp_count),0) FROM loyalty_cards)||' avail='||(SELECT count(*) FROM rewards WHERE status='AVAILABLE')||' hash='||md5((SELECT coalesce(string_agg(id::text||status::text,',' ORDER BY id),'') FROM rewards)||(SELECT coalesce(string_agg(id::text||stamps_after::text,',' ORDER BY id),'') FROM loyalty_operations)||(SELECT coalesce(string_agg(user_id::text||role::text||status::text,',' ORDER BY id),'') FROM merchant_memberships))"
A="$(q "$SRC" "$FP")"; B="$(q av_restore_check "$FP")"
echo "source  : $A"; echo "restauree: $B"
[ "$A" = "$B" ] && echo "T15 OK : restauration identique" || { echo "T15 ECHEC"; exit 1; }
rm -f "$DUMP"
