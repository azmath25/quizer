#!/usr/bin/env bash
# Release static assets only after a read-only Router v2 check. No model calls.
set -Eeuo pipefail
umask 077
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
[[ $(git branch --show-current) == revision/unified-quizer-20261214 ]]
[[ -z $(git status --porcelain --untracked-files=no) ]]
[[ $(git remote get-url origin) == *azmath25/quizer.git ]]
pin=$(git rev-parse HEAD)
export PATH="$HOME/.local/node-v22.23.4/bin:$PATH"
[[ $(node -p 'parseInt(process.versions.node)') -ge 22 ]]
project=sat-quiz-fd317
[[ $(gcloud projects describe "$project" --format='value(projectNumber)') == 476816329871 ]]
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git archive "$pin" | tar -x -C "$work"
cd "$work"
npm ci --no-audit --no-fund
npm ci --prefix functions --no-audit --no-fund
# A clean archive lacks the generated modules imported by route-turn.js.
npm run prepare:backend
node scripts/release/check-router.mjs
gcloud firestore indexes composite list --project "$project" --format=json | node scripts/release/check-indexes.mjs
npm run verify:static
npm run build
test -f dist/ai.html
test -f dist/ai/quiz.html
test ! -d dist/functions
test ! -d dist/private
printf '%s\n' "$pin" > dist/release.txt
printf '%s\n' '{"hosting":{"site":"sat-quiz-fd317","public":"dist","ignore":["firebase.json","**/.*","**/node_modules/**"],"headers":[{"source":"/release.txt","headers":[{"key":"Cache-Control","value":"no-store"}]}]}}' > hosting.json
export FIREBASE_HOSTING_UPLOAD_CONCURRENCY="${FIREBASE_HOSTING_UPLOAD_CONCURRENCY:-2}"
echo "HOSTING_ONLY pin=$pin concurrency=$FIREBASE_HOSTING_UPLOAD_CONCURRENCY"
./node_modules/.bin/firebase deploy --only hosting --config hosting.json --project "$project" --non-interactive
[[ $(curl -fsS --retry 3 --max-time 30 "https://sat-quiz-fd317.web.app/release.txt?v=$pin") == "$pin" ]]
echo "HOSTING_ONLY_PASS $pin"
