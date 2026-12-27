#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
: "${CASINO_ORIGIN:?Set CASINO_ORIGIN to the canonical HTTPS site origin}"
export CASINO_ORIGIN
node -e 'let u=new URL(process.env.CASINO_ORIGIN);if(u.origin!==process.env.CASINO_ORIGIN||u.protocol!=="https:")throw Error("Invalid site origin")'
# Use one explicit target for Vite and the server CSP. A developer's
# VITE_CONVEX_URL from .env.local must never select a hosted deployment.
convex_json=$(node --import tsx --input-type=module -e '
  import { labOrigin } from "./operator/hostedPolicy.ts";
  console.log(JSON.stringify(labOrigin(process.env.CASINO_CONVEX_URL)));
')
VITE_CASINO_ORIGIN="$CASINO_ORIGIN" VITE_CONVEX_URL="${CASINO_CONVEX_URL:-}" VITE_SENTRY_DSN="" VITE_HEDRA_LIVE=0 npm run build
node_modules/.bin/esbuild operator/serve.ts --bundle --platform=node --target=node22 --format=esm --define:process.env.CASINO_CONVEX_URL="$convex_json" --outfile=output/host/server.mjs
printf 'CASINO_ORIGIN=%s\n' "$CASINO_ORIGIN" >output/host/origin
COPYFILE_DISABLE=1 tar -czf output/host/ai-casino.tgz dist -C output/host server.mjs origin -C ../../deploy ai-casino.service trials.conf
