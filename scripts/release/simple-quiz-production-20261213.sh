#!/usr/bin/env bash
# Run from the existing Quizer Cloud Shell checkout. No model calls.
set -Eeuo pipefail
umask 077
PROJECT=sat-quiz-fd317
MIMO_PROJECT=mimo-backend-513412
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"
export PATH="$HOME/.local/node-v22.23.4/bin:$PATH"
[[ "$(node -p 'process.versions.node.split(".")[0]')" == 22 ]] || { echo "Use Node 22"; exit 2; }
[[ "$(git branch --show-current)" == release/ai-full-test-20261213 ]] || exit 2
[[ "$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')" == 476816329871 ]] || exit 2
[[ "$(gcloud projects describe "$MIMO_PROJECT" --format='value(projectNumber)')" == 993130348924 ]] || exit 2
[[ -f functions/.env.sat-quiz-fd317 ]] || { echo "Missing existing Quizer production dotenv; do not overwrite production settings."; exit 2; }
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
git clone --quiet --single-branch --branch release/quizer-simple-20261213 https://github.com/azmath25/mimo-backend.git "$WORK/mimo"
git -C "$WORK/mimo" checkout --quiet --detach ee14e137138bae02ff40aa9479d6758c4045f87d
gcloud config set project "$MIMO_PROJECT" --quiet
(cd "$WORK/mimo" && python3 deployment/quizer-simple-release-cloudshell.py --apply && python3 deployment/publish-quizer-v3-cloudshell.py)
gcloud config set project "$PROJECT" --quiet
if gcloud auth application-default print-access-token >/dev/null 2>&1; then
  gcloud auth application-default set-quota-project "$PROJECT" || echo "Using existing Cloud Shell credentials."
fi
[[ -x node_modules/.bin/firebase ]] || npm ci --no-audit --no-fund
[[ -d functions/node_modules/firebase-admin ]] || npm ci --prefix functions --no-audit --no-fund
npm run prepare:backend
npm run build
# Previous api and compiler bridge are already deployed; update only new quiz
# PDF and changed batch entry points, reconciliation and scheduled worker.
./node_modules/.bin/firebase deploy --project "$PROJECT" --non-interactive --only 'functions:mathquiz:mimoQuizPdf,functions:mathquiz:mimoBatchStart,functions:mathquiz:mimoBatchGetPage,functions:mathquiz:mimoBatchImage,functions:mathquiz:mimoBatchRetryFigure,functions:mathquiz:mimoBatchReconcile,functions:mathquiz:mimoBatchRetryPage,functions:mathquiz:mimoBatchSweep'
git clone --quiet --single-branch --branch perf/quizer-latency-20261213 https://github.com/azmath25/quizer.git "$WORK/core"
git -C "$WORK/core" checkout --quiet --detach c096ec6296fb3be05febf430643396cb741c1cb3
(cd "$WORK/core" && node scripts/build.mjs)
mkdir -p "$WORK/site/ai"
cp -a "$WORK/core/dist/." "$WORK/site/"
cp -a dist/. "$WORK/site/ai/"
printf 'Core: %s\nAI: %s\nMimo: %s\n' "$(git -C "$WORK/core" rev-parse HEAD)" "$(git rev-parse HEAD)" "$(git -C "$WORK/mimo" rev-parse HEAD)" > "$WORK/site/release.txt"
printf '{"hosting":{"site":"sat-quiz-fd317","public":"site","ignore":["firebase.json","**/.*","**/node_modules/**"]}}\n' > "$WORK/firebase.json"
export FIREBASE_HOSTING_UPLOAD_CONCURRENCY=3
./node_modules/.bin/firebase deploy --project "$PROJECT" --config "$WORK/firebase.json" --only hosting --non-interactive
printf '\nQuizer AI: https://sat-quiz-fd317.web.app/ai/\nCore: https://sat-quiz-fd317.web.app/\n'
