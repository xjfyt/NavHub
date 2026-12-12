#!/bin/sh
# Offline by default. Pass a local candidate image to exercise a disposable stack.
set -eu
unset COMPOSE_PROJECT_NAME COMPOSE_FILE COMPOSE_ENV_FILES COMPOSE_PROFILES
unset PG_USER PG_PASSWORD PG_DATABASE REDIS_PASSWORD ADMIN_PASSWORD NAVHUB_PUBLISH
root=$(CDPATH='' cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
cleanup() {
  if [ -f "$work/live/compose.yaml" ]; then
    (cd "$work/live" && docker compose down --volumes) || return 1
  fi
  rm -rf "$work"
}
trap cleanup EXIT
install_navhub() { sh "$root/scripts/install.sh" "$@"; }
reject() { if install_navhub --generate-only "$@" >/dev/null 2>&1; then echo "Accepted invalid input" >&2; exit 1; fi; }
for i in a b; do
  install_navhub --dir "$work/$i" --generate-only --port 18990 >"$work/$i.log"
  (cd "$work/$i" &&
    grep -q '127.0.0.1:18990:8088' compose.yaml &&
    grep -q '^public_url = "http://127.0.0.1:18990"' config.toml &&
    grep -q '^ADMIN_PASSWORD=[a-f0-9]\{40\}$' .env &&
    grep -q '^PG_PASSWORD=[a-f0-9]\{48\}$' .env &&
    grep -q '^REDIS_PASSWORD=[a-f0-9]\{48\}$' .env &&
    [ "$(find .env -perm 600)" = ".env" ] &&
    [ "$(find config.toml -perm 644)" = "config.toml" ] &&
    [ "$(find . -type d -perm 700)" = "." ])
  if cut -d= -f2 "$work/$i/.env" | tail -3 | grep -Fqf - "$work/$i.log" "$work/$i/config.toml" "$work/$i/compose.yaml"; then
    echo "Unexpected plaintext credential outside .env" >&2; exit 1
  fi
done
if cmp -s "$work/a/.env" "$work/b/.env"; then exit 1; fi
cp "$work/a/.env" "$work/original"
reject --dir "$work/a"
ln -s "$work/a" "$work/link"
reject --dir "$work/link"
cmp "$work/a/.env" "$work/original" >/dev/null
for port in 0 010 65536 '127.0.0.1:80' '8088:8088'; do reject --dir "$work/bad" --port "$port"; done
reject --dir "$work/bad" --image 'bad image'
[ ! -e "$work/bad" ]
echo "Offline configuration, random credentials, file modes and overwrite guards OK"
if [ "$#" -eq 0 ]; then exit 0; fi
docker image inspect "$1" >/dev/null
port=${NAVHUB_TEST_PORT:-}
if [ -z "$port" ]; then
  port=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')
fi
install_navhub --dir "$work/live" --port "$port" --image "$1"
(cd "$work/live"
  [ "$(docker compose port navhub 8088)" = "127.0.0.1:$port" ]
  docker compose exec -T navhub sh -c 'test "$(id -u)" = 10001 && test -r /app/config.toml'
  curl --noproxy '*' -fsS "http://127.0.0.1:$port/api/readyz" >/dev/null
  # Never put the generated password into a process argument or a log.
  awk -F= '/^ADMIN_PASSWORD=/{printf "{\"username\":\"superadmin\",\"password\":\"%s\"}",$2}' .env |
    curl --noproxy '*' -fsS -H "Origin: http://127.0.0.1:$port" -H "Content-Type: application/json" \
      --data-binary @- "http://127.0.0.1:$port/auth/password" >/dev/null
)
echo "Container config, readiness and random admin login OK"
