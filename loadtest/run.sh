#!/usr/bin/env bash
# Même chose que run.ps1 pour Linux/macOS/Git Bash (ou un second VPS qui tire).
#   ./loadtest/run.sh smoke|load|stress|spike|soak|breakpoint|all  [BASE_URL]
set -euo pipefail
cd "$(dirname "$0")"
SCENARIO="${1:-smoke}"
BASE_URL="${2:-https://www.le-cercle-esport.fr}"
PAUSE="${PAUSE:-300}"
mkdir -p results

run() {
  local stamp; stamp="$(date +%Y%m%d-%H%M%S)"
  echo "=== $1 -> $BASE_URL ($stamp) ==="
  MSYS_NO_PATHCONV=1 docker run --rm -i -v "$PWD:/t" -e SCENARIO="$1" -e BASE_URL="$BASE_URL" \
    grafana/k6 run --summary-export "/t/results/$1-$stamp.json" /t/site.js
  echo "=== $1 terminé à $(date +%H:%M:%S) ==="
}

if [ "$SCENARIO" = "all" ]; then
  for s in smoke load spike stress breakpoint; do
    run "$s"; [ "$s" = breakpoint ] || { echo "Pause ${PAUSE}s..."; sleep "$PAUSE"; }
  done
else
  run "$SCENARIO"
fi
