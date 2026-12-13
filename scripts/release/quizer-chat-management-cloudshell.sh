#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
export PATH="$HOME/.local/node-v22.23.4/bin:$PATH"
export GOOGLE_CLOUD_QUOTA_PROJECT=sat-quiz-fd317 CLOUDSDK_BILLING_QUOTA_PROJECT=sat-quiz-fd317 GOOGLE_CLOUD_PROJECT=sat-quiz-fd317 GCLOUD_PROJECT=sat-quiz-fd317 CLOUDSDK_CORE_PROJECT=sat-quiz-fd317
gcloud config set project sat-quiz-fd317
gcloud config set billing/quota_project sat-quiz-fd317
node scripts/sync-functions-shared.mjs
(cd functions && npm ci --no-audit --no-fund && node --test test/mimo-ai-hub.test.mjs test/mimo-memory-store.test.mjs test/mimo-chat-management.test.mjs)
firebase deploy --project sat-quiz-fd317 --only functions:mathquiz:mimoAiHub,functions:mathquiz:mimoAiMemorySweep --non-interactive
