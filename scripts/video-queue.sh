#!/usr/bin/env bash
# Runs the video-generation units in docs order, at most three at a time, on GPT-6.2-Sol.
# usage: scripts/video-queue.sh <file with one unit name per line>
set -uo pipefail
cd "$(dirname "$0")/.."
list=$1; max=${STUDIO_VIDEO_SLOTS:-3}
running() { local n=0 p c; for p in $(pgrep -f 'codex exec'); do c=$(lsof -a -p "$p" -d cwd -Fn 2>/dev/null | grep '^n' | cut -c2-); case "$c" in *piepline-wt/l-*|*piepline-wt/lf*|*piepline-wt/p1-*) n=$((n+1));; esac; done; echo $n; }
while read -r unit; do
  [ -n "$unit" ] || continue
  while [ "$(running)" -ge "$max" ]; do sleep 60; done
  echo "$(date +%H:%M) start $unit"
  (bash scripts/worker.sh "$unit" sol > ".studio/runs/$unit.launch.log" 2>&1; echo "exit=$?" >> ".studio/runs/$unit.launch.log") &
  sleep 90
done < "$list"
wait
