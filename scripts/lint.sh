#!/usr/bin/env bash
# Lints each package in its own process, three at a time. Type-aware linting of the
# whole repo in one process runs past Node's 4 GB heap.
set -euo pipefail
cd "$(dirname "$0")/.."
{
  printf '%s\0' packages/*/ apps/*/
  # Everything outside a package.
  printf '%s\0' .
} | xargs -0 -n 1 -P 3 sh -c '
  if [ "$1" = . ]; then
    exec pnpm exec eslint . --ignore-pattern "packages/**" --ignore-pattern "apps/**"
  fi
  exec pnpm exec eslint "$1" --no-error-on-unmatched-pattern
' lint
