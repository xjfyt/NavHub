#!/usr/bin/env bash
# A failed (or unconfigured) notifier must never prevent a backup from running.
set -uo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)" || exit 1
if (( $# == 0 )); then
  set -- "$here/backup.sh"
fi
if (unset NAVHUB_AGENT_TOKEN NAVHUB_AGENT_TOKEN_FILE; "$@"); then
  result=0
  report=backup-ok
else
  result=$?
  report=backup-failed
fi
if ! (unset PG_PASSWORD PGPASSWORD DATABASE_URL; "${NAVHUB_AGENT_BIN:-navhub-agent}" "$report"); then
  printf '备份心跳上报未送达，任务本身的退出码为 %d\n' "$result" >&2
  if (( result == 0 )); then exit 1; fi
fi
exit "$result"
