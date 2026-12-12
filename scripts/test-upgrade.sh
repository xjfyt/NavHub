#!/usr/bin/env bash
# Exercise the released binary and the candidate on isolated, disposable data.
set -euo pipefail
candidate=${1:-navhub:local-wetab}
legacy=${NAVHUB_LEGACY_IMAGE:-ghcr.io/xjfyt/navhub:v0.2.5}
pg=${NAVHUB_TEST_PG:-postgres:15-alpine}
cache=${NAVHUB_TEST_REDIS:-redis:7-alpine}
docker image inspect "$candidate" >/dev/null
work=$(mktemp -d)
lab="navhub-qa-$(basename "$work" | tr '[:upper:]' '[:lower:]')"
password=$(openssl rand -hex 18)
cleanup() {
  docker rm -fv "$lab-app" "$lab-db" "$lab-redis" >/dev/null 2>&1 || true
  docker network rm "$lab" >/dev/null 2>&1 || true
  rm -f "$work/before" "$work/after" "$work/fields.sql"
  rmdir "$work"
}
trap cleanup EXIT
docker network create --internal "$lab" >/dev/null
docker run -d --network "$lab" --network-alias postgres --name "$lab-db" \
  -e POSTGRES_USER=navhub -e POSTGRES_PASSWORD="$password" "$pg" >/dev/null
docker run -d --network "$lab" --network-alias redis --name "$lab-redis" "$cache" >/dev/null
for _ in {1..60}; do
  if docker exec "$lab-db" pg_isready -h 127.0.0.1 -U navhub >/dev/null; then break; fi
  sleep 1
done
sql() { docker exec -i "$lab-db" psql -U navhub -d "$1" -XqAt -v ON_ERROR_STOP=1; }
start_app() {
  docker run -d --name "$lab-app" --network "$lab" \
    -e NAVHUB__DATABASE__HOST=postgres -e NAVHUB__DATABASE__USER=navhub \
    -e NAVHUB__DATABASE__PASSWORD="$password" -e NAVHUB__DATABASE__DATABASE="$1" \
    -e NAVHUB__REDIS__HOST=redis "$2" >/dev/null
  for _ in {1..60}; do
    if docker exec "$lab-app" wget -qO- http://127.0.0.1:8088/api/healthz 2>/dev/null | grep -q '^OK'; then return; fi
    if [[ $(docker inspect --format '{{.State.Running}}' "$lab-app") != true ]]; then break; fi
    sleep 1
  done
  docker logs --tail 8 "$lab-app" >&2
  return 1
}
start_app navhub "$legacy"
docker rm -f "$lab-app" >/dev/null
sql navhub <<'SQL'
CREATE DATABASE fresh;
INSERT INTO users(username,email,role) VALUES ('qa','qa@example.test','user') RETURNING id AS uid \gset
INSERT INTO groups(name,owner_id) VALUES ('旧分类',:'uid') RETURNING id AS gid \gset
INSERT INTO icons(group_id,name,url) VALUES (:'gid','图标','https://example.test');
INSERT INTO icons(group_id,name,is_folder,sort_order) VALUES (:'gid','旧文件夹',true,1) RETURNING id AS fid \gset
INSERT INTO folder_items(folder_icon_id,name,url,sort_order) VALUES
  (:'fid','A','https://example.test/a',0),(:'fid','B','https://example.test/b',1);
INSERT INTO widgets(group_id,widget_type,config,sort_order) VALUES (:'gid','clock','{"hour12":true}',2);
INSERT INTO user_preferences(user_id,tweaks) VALUES (:'uid','{"keepMyPref":true}');
SQL
sql navhub >"$work/fields.sql" <<'SQL'
SELECT format('COPY (SELECT %s FROM %I ORDER BY 1) TO STDOUT;',
  string_agg(quote_ident(column_name),',' ORDER BY ordinal_position),table_name)
FROM information_schema.columns WHERE table_schema='public' AND
 table_name IN ('groups','icons','folder_items','widgets','user_preferences')
GROUP BY table_name ORDER BY table_name;
SQL
sql navhub <"$work/fields.sql" >"$work/before"
start_app navhub "$candidate"
sql navhub <"$work/fields.sql" >"$work/after"
test -s "$work/before" && cmp "$work/before" "$work/after"
test "$(sql navhub <<< 'SELECT max(version) FROM _sqlx_migrations')" -ge 50
for table in personal_api_keys service_entries service_pauses service_jobs service_samples \
             resource_observations automation_channels service_alerts fleet_backup_runs fleet_devices fleet_traffic fleet_samples fleet_events service_spaces service_space_items \
             service_space_readers service_edges service_portals service_portal_items; do
  test "$(sql navhub <<< "SELECT count(*) FROM $table")" = 0
done
echo "Upgrade OK, $(wc -l <"$work/after" | tr -d ' ') rows preserved"
docker rm -f "$lab-app" >/dev/null
start_app fresh "$candidate"
test "$(sql fresh <<< "SELECT count(*) FROM (SELECT group_id FROM icons WHERE image_url LIKE '/brands/%.svg' GROUP BY group_id HAVING count(*)=8) t")" = 5
test "$(sql fresh <<< 'SELECT count(*) FROM icons')" = 40
test "$(sql fresh <<< "SELECT count(*) FROM widgets w JOIN groups g ON g.id=w.group_id WHERE g.name='AI 首页' AND w.widget_type='search'")" = 1
echo 'Fresh install OK, 5 categories, 40 icons and one home search widget'
