#!/usr/bin/env bash
set -euo pipefail

mkdir -p candidate
archive="$PWD/candidate/edge-api.tgz"
tar --exclude='._*' --exclude='*.test.ts' -czf "$archive" \
  backend/src backend/supabase packages/contracts/src packages/contracts/package.json
target=$(mktemp -d)
tar -xzf "$archive" -C "$target"
cd "$target/backend/supabase/functions/api"
deno check --no-lock --config deno.json index.ts

export FIREBASE_PROJECT_ID=demo-levelmaxing SUPABASE_URL=https://upstream.invalid
export LEVELMAXING_PUBLISHABLE_KEY=sb_publishable_fixture
export LEVELMAXING_CURSOR_SECRET=synthetic-ephemeral-ci-cursor-secret-01234
deno run --no-lock --config deno.json --allow-env --allow-net=0.0.0.0:8000 index.ts &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
base=http://127.0.0.1:8000/functions/v1/api
curl --retry 15 --retry-delay 1 --retry-connrefused --max-time 3 -fsS "$base/healthz" | jq -e '.status == "ok"'
for route in session admin/access; do
  code=$(curl -sS --max-time 3 -o problem.json -w '%{http_code}' "$base/v1/$route")
  test "$code" = 401
  jq -e '.code == "unauthenticated"' problem.json
done
