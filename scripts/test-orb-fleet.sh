#!/usr/bin/env bash
# Explicit local-only integration test. See docs/04-modules/07-services/11-orbstack.md.
set -euo pipefail
if [[ $# != 1 && $# != 2 ]]; then
  echo "Usage: $0 OUTPUT_DIRECTORY [STATIC_LINUX_AGENT]" >&2
  exit 2
fi
umask 077
base=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
out=$1
if [[ $# == 2 ]]; then
  agent=$2
else
  agent="$out/static/navhub-agent"
  if [[ -e $agent ]]; then
    echo "Use a new directory or explicitly supply the existing static binary." >&2
    exit 2
  fi
  docker build -f "$base/agent/Dockerfile.static" --output "type=local,dest=$out/static" "$base/agent"
fi
exec python3 -B "$base/scripts/orb_fleet.py" "$out" "$agent"
