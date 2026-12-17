#!/bin/sh
# New installations only. Existing Compose projects and volumes are never reused.
set -eu
umask 077
fail() { printf '%s\n' "$*" >&2; exit 1; }
usage() {
  cat <<'HELP'
sh scripts/install.sh [--generate-only] [--dir DIRECTORY] [--port PORT] [--image IMAGE]
  --generate-only  Generate files without contacting Docker or the network
  --dir            New directory (default: $HOME/navhub)
  --port           Host loopback port (default: 8088)
  --image          Published or local image (default: ghcr.io/xjfyt/navhub:v0.3.2)
HELP
}
dir="$HOME/navhub"
port=8088
image=ghcr.io/xjfyt/navhub:v0.3.2
generate=no
while [ "$#" -gt 0 ]; do
  case "$1" in
    --generate-only) generate=yes ;;
    --dir|--port|--image)
      [ "$#" -gt 1 ] && [ -n "$2" ] || fail "Missing value for $1"
      case "$1" in
        --dir) dir=$2 ;;
        --port) port=$2 ;;
        --image) image=$2 ;;
      esac
      shift ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; fail "Unknown option: $1" ;;
  esac
  shift
done
case "$port" in *[!0-9]*|0*|??????*) fail "Invalid port" ;; esac
[ "$port" -le 65535 ] || fail "Invalid port"
case "$image" in *[!A-Za-z0-9_./:@-]*|[!A-Za-z0-9]*) fail "Invalid image reference" ;; esac
case "$dir" in /*) ;; *) dir="$PWD/$dir" ;; esac
root=$(CDPATH='' cd "$(dirname "$0")/.." && pwd)
[ -f "$root/config.example.toml" ] && [ -f "$root/docker-compose.yaml" ] || fail "Run from a NavHub checkout"
command -v openssl >/dev/null || fail "OpenSSL required"
if [ "$generate" = no ]; then
  docker compose version >/dev/null || fail "Docker Compose required"
  docker info >/dev/null || fail "Docker daemon unavailable"
fi
# Never inherit another deployment's project name, port or credentials.
unset COMPOSE_PROJECT_NAME COMPOSE_FILE COMPOSE_ENV_FILES COMPOSE_PROFILES
unset PG_USER PG_PASSWORD PG_DATABASE REDIS_PASSWORD ADMIN_PASSWORD NAVHUB_PUBLISH
project=navhub-$(openssl rand -hex 8)
database=$(openssl rand -hex 24)
cache=$(openssl rand -hex 24)
admin=$(openssl rand -hex 20)
[ "${#project}" -eq 23 ] && [ "${#database}" -eq 48 ] && [ "${#cache}" -eq 48 ] && [ "${#admin}" -eq 40 ] || fail "Credential generation failed"
# mkdir is atomic. Even an existing empty directory or a symlink is refused.
mkdir -m 700 "$dir" || fail "Choose a NEW directory. Nothing was overwritten."
cd "$dir"
set -C
cat > .env <<EOF
PG_USER=navhub
PG_DATABASE=navhub
PG_PASSWORD=$database
REDIS_PASSWORD=$cache
ADMIN_PASSWORD=$admin
EOF
# Only a single, non-secret file is shared with UID 10001. The parent directory
# stays 0700 on the host. All real bootstrap secrets come from Compose.
sed -e "s@^public_url = .*@public_url = \"http://127.0.0.1:$port\"@" \
    -e "s@^redirect_uri = .*@redirect_uri = \"http://127.0.0.1:$port/auth/callback\"@" \
    -e 's/^password = "superadmin"/password = "set-via-compose"/' \
    "$root/config.example.toml" > config.toml
chmod 644 config.toml
# Keep dependencies, resource limits, health checks and restart policy aligned
# with the repository's Compose file; refuse to start on an unexpected layout.
awk -v name="$project" -v image="$image" -v port="$port" '
  BEGIN {print "name: " name}
  /^ *#/ {next}
  /^    build: \.$/ {
    print "    image: \"" image "\""
    print "    volumes:"
    print "      - type: bind"
    print "        source: ./config.toml"
    print "        target: /app/config.toml"
    print "        read_only: true"
    print "        bind:"
    print "          create_host_path: false"
    app++; next
  }
  /NAVHUB_PUBLISH/ {
    print "      - \"127.0.0.1:" port ":8088\""
    ports++; next
  }
  /^      - NAVHUB__REDIS__HOST=redis$/ {
    print
    print "      - NAVHUB__REDIS__PASSWORD=${REDIS_PASSWORD:?Redis credential required}"
    print "      - NAVHUB__SUPERADMIN__PASSWORD=${ADMIN_PASSWORD:?Administrator credential required}"
    env++; next
  }
  /^  redis:$/ {
    print
    print "    environment:"
    print "      REDISCLI_AUTH: \"${REDIS_PASSWORD:?Redis credential required}\""
    print "    command: [\"redis-server\", \"--requirepass\", \"${REDIS_PASSWORD:?Redis credential required}\"]"
    redis++; next
  }
  {print}
  END {if (app!=1 || ports!=1 || env!=1 || redis!=1) exit 1}
' "$root/docker-compose.yaml" > compose.yaml || fail "Unsupported Compose template, not starting"
printf 'Created %s (project %s)\n' "$dir" "$project"
printf 'Initial login: superadmin. Read ADMIN_PASSWORD in %s/.env privately.\n' "$dir"
if [ "$generate" = yes ]; then
  printf 'Configuration only. To start, run docker compose up -d --wait in that directory.\n'
  exit 0
fi
compose() { docker compose --env-file .env -f compose.yaml -p "$project" "$@"; }
compose config -q
compose up -d --wait --wait-timeout 180 || fail "Startup failed. Review docker compose ps and docker compose logs in $dir. Files and volumes were preserved."
printf 'Ready at http://127.0.0.1:%s/\n' "$port"
