#!/usr/bin/env bash
# Prepares one unit of work for the pull-request writer (docs/briefs/pull-request-writer.md):
# a folder holding the real diff, the file list, the commits and the lead's notes.
# usage: pr-unit.sh <units-dir> <name> <base-sha> <head-sha> <lead-notes-file>
set -euo pipefail
dir=$1; name=$2; base=$3; head=$4; notes=$5
unit="$dir/$name"
mkdir -p "$unit"
cp docs/BRIEF.md "$dir/BRIEF.md"
git diff "$base" "$head" -- . ':(exclude)pnpm-lock.yaml' ':(exclude)**/fixtures/**' \
  ':(exclude)*.png' ':(exclude)*.mp4' ':(exclude)*.woff2' ':(exclude)*.ttf' > "$unit/diff.patch"
git diff --stat=200 "$base" "$head" > "$unit/stat.txt"
git log --no-merges --format='%h %s%n%b' "$base..$head" > "$unit/commits.txt"
cp "$notes" "$unit/lead-notes.md"
echo "$unit: $(wc -l < "$unit/diff.patch") diff lines"
