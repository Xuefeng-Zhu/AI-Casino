#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
: "${CASINO_ORIGIN:?Set CASINO_ORIGIN to the canonical HTTPS site origin}"
export CASINO_ORIGIN
node -e 'let u=new URL(process.env.CASINO_ORIGIN);if(u.origin!==process.env.CASINO_ORIGIN||u.protocol!=="https:")throw Error("Invalid site origin")'
VITE_CASINO_ORIGIN="$CASINO_ORIGIN" VITE_CONVEX_URL="" VITE_SENTRY_DSN="" VITE_HEDRA_LIVE=0 npm run build
node_modules/.bin/esbuild operator/serve.ts --bundle --platform=node --target=node22 --format=esm --outfile=output/host/server.mjs
printf 'CASINO_ORIGIN=%s\n' "$CASINO_ORIGIN" >output/host/origin
COPYFILE_DISABLE=1 tar -czf output/host/ai-casino.tgz dist -C output/host server.mjs origin -C ../../deploy ai-casino.service trials.conf
