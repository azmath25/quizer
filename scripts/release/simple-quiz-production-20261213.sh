#!/usr/bin/env bash
# Run from the existing Quizer Cloud Shell checkout. No model calls.
set -Eeuo pipefail
umask 077
PROJECT=sat-quiz-fd317
MIMO_PROJECT=mimo-backend-513412
MIMO_PIN=aa939b34b4aef7a61d0cdba7db3adbfdaff2f473
MODE="${1:-full}"
[[ "$MODE" == full || "$MODE" == --quizer-only || "$MODE" == --mimo-only ]] || { echo "Usage: $0 [--quizer-only | --mimo-only]"; exit 2; }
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
if [[ "$MODE" != --quizer-only ]]; then
  git clone --quiet --single-branch --branch release/quizer-simple-20261213 https://github.com/azmath25/mimo-backend.git "$WORK/mimo"
git -C "$WORK/mimo" checkout --quiet --detach "$MIMO_PIN"
gcloud config set project "$MIMO_PROJECT" --quiet
(cd "$WORK/mimo" && python3 deployment/quizer-simple-release-cloudshell.py --apply && python3 deployment/publish-quizer-v3-cloudshell.py)
  if [[ "$MODE" == --mimo-only ]]; then
    gcloud config set project "$PROJECT" --quiet
    echo "Mimo backend updated; Quizer frontend unchanged."
    exit 0
  fi
else
  echo "Resuming Quizer only; Mimo rollout and v3 publication must already be complete."
fi
# Cloud Shell may retain its original consumer project in environment variables
# even after gcloud config set project. Set both CLI and ADC quota overrides.
export GOOGLE_CLOUD_QUOTA_PROJECT="$PROJECT" CLOUDSDK_BILLING_QUOTA_PROJECT="$PROJECT"
export GOOGLE_CLOUD_PROJECT="$PROJECT" GCLOUD_PROJECT="$PROJECT" CLOUDSDK_CORE_PROJECT="$PROJECT"
gcloud config set project "$PROJECT" --quiet
gcloud config set billing/quota_project "$PROJECT" --quiet
gcloud services enable firebase.googleapis.com cloudresourcemanager.googleapis.com --project "$PROJECT" --quiet
[[ -x node_modules/.bin/firebase ]] || npm ci --no-audit --no-fund
[[ -d functions/node_modules/firebase-admin ]] || npm ci --prefix functions --no-audit --no-fund
npm run prepare:backend
npm run build
# Previous api and compiler bridge are already deployed; update only new quiz
# PDF and changed batch entry points, reconciliation and scheduled worker.
./node_modules/.bin/firebase deploy --project "$PROJECT" --non-interactive --only 'functions:mathquiz:mimoQuizPdf,functions:mathquiz:mimoBatchStart,functions:mathquiz:mimoBatchStatus,functions:mathquiz:mimoBatchGetPage,functions:mathquiz:mimoBatchImage,functions:mathquiz:mimoBatchRetryFigure,functions:mathquiz:mimoBatchReconcile,functions:mathquiz:mimoBatchRetryPage,functions:mathquiz:mimoBatchSweep'
git clone --quiet --single-branch --branch perf/quizer-latency-20261213 https://github.com/azmath25/quizer.git "$WORK/core"
git -C "$WORK/core" checkout --quiet --detach c096ec6296fb3be05febf430643396cb741c1cb3
(cd "$WORK/core" && node scripts/build.mjs)
mkdir -p "$WORK/site/ai"
cp -a "$WORK/core/dist/." "$WORK/site/"
cp -a dist/. "$WORK/site/ai/"
printf 'Core: %s\nAI: %s\nMimo: %s\n' "$(git -C "$WORK/core" rev-parse HEAD)" "$(git rev-parse HEAD)" "$MIMO_PIN" > "$WORK/site/release.txt"
printf '{"hosting":{"site":"sat-quiz-fd317","public":"site","ignore":["firebase.json","**/.*","**/node_modules/**"]}}\n' > "$WORK/firebase.json"
export FIREBASE_HOSTING_UPLOAD_CONCURRENCY=3
./node_modules/.bin/firebase deploy --project "$PROJECT" --config "$WORK/firebase.json" --only hosting --non-interactive
printf '\nQuizer AI: https://sat-quiz-fd317.web.app/ai/\nCore: https://sat-quiz-fd317.web.app/\n'
