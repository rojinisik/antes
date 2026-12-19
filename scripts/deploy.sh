#!/usr/bin/env bash
# Publishes web/ to the Vercel project "antes", and to no other project.
set -euo pipefail
cd "$(dirname "$0")/../web"
PROJECT=antes
linked() { grep -q "\"projectName\": *\"$PROJECT\"" .vercel/project.json 2>/dev/null; }

if ! linked; then
  rm -rf .vercel
  vercel project add "$PROJECT" </dev/null || echo "  project exists, using it"
  vercel link --yes --project "$PROJECT" </dev/null
fi
linked || { echo "STOPPED: this folder is not linked to $PROJECT." >&2; exit 1; }

for k in SOURCE_A_SECRET SOURCE_B_SECRET PAYER_SECRET CRON_SECRET; do
  v=$(sed -n "s/^$k=//p" .env.local)
  [ -n "$v" ] || { echo "STOPPED: $k is missing. Run scripts/web-setup.sh first." >&2; exit 1; }
  echo "== $k"
  printf '%s' "$v" | vercel env add "$k" --environment production --force
done
vercel --prod --yes </dev/null
