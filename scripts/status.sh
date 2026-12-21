#!/usr/bin/env bash
# Shows every worker worktree: its branch, whether its work is merged into main,
# how much uncommitted work it holds, and when a file in it last changed.
cd "$(dirname "$0")/.."
printf '%-24s %-10s %-22s %-10s %s\n' WORKER STATE UNCOMMITTED "LAST EDIT" FOLDER
for tree in ../piepline-wt/*/; do
  name=$(basename "$tree")
  branch=$(git -C "$tree" branch --show-current)
  files=$(git -C "$tree" status --short | wc -l | tr -d ' ')
  ahead=$(git rev-list --count "main..$branch" 2>/dev/null || echo "?")
  if [ "$files" != 0 ]; then state=working
  elif [ "$ahead" = 0 ]; then state=merged
  else state="unmerged"; fi
  last=$(find "$tree" -type f -not -path '*/node_modules/*' -not -path '*/.git/*' -not -path '*/.next/*' \
    -not -path '*/.studio/*' -mmin -600 -exec stat -f '%m' {} + 2>/dev/null | sort -n | tail -1)
  [ -n "$last" ] && last=$(date -r "$last" +%H:%M) || last="-"
  lines=$(git -C "$tree" diff --shortstat | sed -E 's/ files? changed//; s/ insertions?\(\+\)/+/; s/ deletions?\(-\)/-/; s/,//g; s/^ //')
  printf '%-24s %-10s %-22s %-10s %s\n' "$name" "$state" "${files} files ${lines}" "$last" "../piepline-wt/$name"
done
echo
echo "main: $(git log --oneline -1)"
echo "GitHub is $(git rev-list --count origin/main..main) commits behind local main"
