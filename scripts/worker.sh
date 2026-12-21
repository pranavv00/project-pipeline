#!/usr/bin/env bash
# Runs one worker agent on a brief, in its own worktree beside the repo.
# usage: scripts/worker.sh <name> [astra|sol|helium] [extra note file]
#   sol runs GPT-6.2-Sol through Codex at high effort; set STUDIO_SOL_EFFORT to change it.
#   helium runs Gemini Helium at extra-high effort; set STUDIO_AGY_MODEL to another `agy models` name to change it.
#   <name>  a brief in docs/briefs/<name>.md; the worktree is ../piepline-wt/<name> on branch wt/<name>
# The worker's last message is saved to .studio/runs/<name>.report.md and its full log beside it.
# Workers do not commit. Afterwards: run `pnpm check` in the worktree, commit there, then merge.
set -euo pipefail
cd "$(dirname "$0")/.."
name=$1; kind=${2:-astra}; note=${3:-}
root=$PWD; tree="$root/../piepline-wt/$name"; runs="$root/.studio/runs"
mkdir -p "$runs"
if [ ! -d "$tree" ]; then
  git worktree add -q -b "wt/$name" "$tree" main
  (cd "$tree" && pnpm install --prefer-offline >/dev/null)
fi
prompt="$runs/$name.prompt.md"
: > "$prompt"
if [ -n "$(git -C "$tree" status --short)" ]; then
  cat >> "$prompt" <<'NOTE'
You are continuing a job. An earlier run left uncommitted work in this worktree, possibly stopped mid-edit. Run `git status --short` and `git diff`, check it compiles with `pnpm typecheck`, and finish it; do not start again. The brief follows.

---

NOTE
fi
cat "$root/docs/briefs/$name.md" >> "$prompt"
[ -n "$note" ] && cat "$note" >> "$prompt"
stamp=$(date +%H%M)
cd "$tree"
case "$kind" in
  astra)
    codex exec -m gpt-6.3-astra -c model_reasoning_effort=medium -c approval_policy=never \
      -s workspace-write -c sandbox_workspace_write.network_access=true \
      -o "$runs/$name.report.md" - < "$prompt" > "$runs/$name.$stamp.log" 2>&1 ;;
  sol)
    codex exec -m gpt-6.2-sol -c model_reasoning_effort="${STUDIO_SOL_EFFORT:-high}" -c approval_policy=never \
      -s workspace-write -c sandbox_workspace_write.network_access=true \
      -o "$runs/$name.report.md" - < "$prompt" > "$runs/$name.$stamp.log" 2>&1 ;;
  helium)
    agy -p "$(cat "$prompt")" --model "${STUDIO_AGY_MODEL:-gemini-helium-xhigh}" --mode auto --sandbox \
      > "$runs/$name.report.md" 2> "$runs/$name.$stamp.log" ;;
  *) echo "unknown worker kind: $kind" >&2; exit 2 ;;
esac
echo "done: $runs/$name.report.md"
git status --short | head -20
