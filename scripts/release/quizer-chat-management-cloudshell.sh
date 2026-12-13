#!/usr/bin/env bash
set -Eeuo pipefail
cd "$(git rev-parse --show-toplevel)"
export PATH="$HOME/.local/node-v22.23.4/bin:$PATH"
[[ "$(node -p 'process.versions.node.split(".")[0]')" == 22 ]] || { echo "Use Node 22"; exit 2; }
[[ "$(gcloud projects describe sat-quiz-fd317 --format='value(projectNumber)')" == 476816329871 ]] || exit 2
[[ -f functions/.env.sat-quiz-fd317 ]] || { echo "Existing production dotenv is required"; exit 2; }
export GOOGLE_CLOUD_QUOTA_PROJECT=sat-quiz-fd317 CLOUDSDK_BILLING_QUOTA_PROJECT=sat-quiz-fd317 GOOGLE_CLOUD_PROJECT=sat-quiz-fd317 GCLOUD_PROJECT=sat-quiz-fd317 CLOUDSDK_CORE_PROJECT=sat-quiz-fd317
gcloud config set project sat-quiz-fd317 --quiet
gcloud config set billing/quota_project sat-quiz-fd317 --quiet
gcloud services enable firebase.googleapis.com cloudresourcemanager.googleapis.com --project sat-quiz-fd317 --quiet
[[ -x node_modules/.bin/firebase ]] || npm ci --no-audit --no-fund
[[ -d functions/node_modules/firebase-admin ]] || npm ci --prefix functions --no-audit --no-fund
npm run prepare:backend
(cd functions && node --test test/mimo-ai-hub.test.mjs test/mimo-memory-store.test.mjs test/mimo-chat-management.test.mjs)
./node_modules/.bin/firebase deploy --project sat-quiz-fd317 --non-interactive --only 'functions:mathquiz:mimoAiHub,functions:mathquiz:mimoAiMemorySweep,functions:mathquiz:mimoBatchList,functions:mathquiz:mimoBatchStatus,functions:mathquiz:mimoExtractList'
