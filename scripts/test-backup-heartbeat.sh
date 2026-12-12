#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export NAVHUB_AGENT_BIN="$tmp/agent" REPORT="$tmp/result"
export NAVHUB_AGENT_TOKEN=synthetic NAVHUB_AGENT_TOKEN_FILE=synthetic PG_PASSWORD=synthetic
cat > "$NAVHUB_AGENT_BIN" <<'AGENT'
#!/usr/bin/env bash
set -eu
[[ -z "${PG_PASSWORD+x}" && "$NAVHUB_AGENT_TOKEN" == synthetic ]]
printf '%s' "$1" > "$REPORT"
exit "$NOTIFIER_STATUS"
AGENT
chmod +x "$NAVHUB_AGENT_BIN"
check_result() {
  local result=0
  export NOTIFIER_STATUS="$2"
  : > "$REPORT"
  "$here/backup-with-heartbeat.sh" bash -c '
    [[ -z "${NAVHUB_AGENT_TOKEN+x}${NAVHUB_AGENT_TOKEN_FILE+x}" && "$PG_PASSWORD" == synthetic ]] || exit 99
    exit "$1"
  ' test "$1" 2>"$tmp/err" || result=$?
  [[ "$result" == "$3" && "$(cat "$REPORT")" == "$4" ]]
}
check_result 0 0 0 backup-ok
check_result 0 8 1 backup-ok
check_result 17 0 17 backup-failed
check_result 17 8 17 backup-failed
echo "Backup heartbeat OK"
