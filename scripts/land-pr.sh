#!/usr/bin/env bash
# Lands one unit of work as a pull request without rewriting any commit:
# push the branch, open the PR, fast-forward main to the commit that already
# merges it locally, wait for GitHub to mark the PR merged, delete the branch.
# usage: land-pr.sh <branch> <head-sha> <main-target-sha> <title> <body-file>
set -euo pipefail
R=pranavv00/project-pipeline
branch=$1; head=$2; target=$3; title=$4; body=$5
git push -q origin "$head:refs/heads/$branch"
url=$(gh pr create --repo $R --base main --head "$branch" --title "$title" --body-file "$body")
echo "opened $url"
git push -q origin "$target:refs/heads/main"
for i in $(seq 1 30); do
  state=$(gh pr view "$url" --repo $R --json state --jq .state)
  [ "$state" = "MERGED" ] && break
  sleep 2
done
echo "state=$state"
[ "$state" = "MERGED" ] && git push -q origin --delete "$branch" && echo "branch deleted"
