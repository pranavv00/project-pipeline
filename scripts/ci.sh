#!/usr/bin/env bash
# The whole gate: lint, typecheck, test. Needs no Docker and no keys.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "== lint"
pnpm lint
echo "== typecheck"
pnpm typecheck
echo "== test"
pnpm test
echo "== ci passed"
