#!/usr/bin/env bash
# Targeted patch after successful full release: no Mimo rebuild, migration or index changes.
# --apply-with-router-test permits one capped router test if evidence is missing.
set -Eeuo pipefail
umask 077
MODE=${1:---plan}
[[ "$MODE" == --plan || "$MODE" == --apply || "$MODE" == --apply-with-router-test ]] || exit 2
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
stage=preflight
trap 'echo "STOP $stage line $LINENO" >&2' ERR
PROJECT=sat-quiz-fd317
REGION=europe-west1
BRANCH=revision/unified-quizer-20261214
[[ $(git branch --show-current) == "$BRANCH" && $(git rev-parse HEAD) == $(git rev-parse "origin/$BRANCH") ]]
[[ -z $(git status --porcelain --untracked-files=no) ]]
[[ $(git remote get-url origin) == *azmath25/quizer.git ]]
QPIN=$(git rev-parse HEAD)
export PATH="$HOME/.local/node-v22.23.4/bin:$PATH"
[[ $(node -p 'parseInt(process.versions.node)') -ge 22 ]]
[[ $(gcloud projects describe "$PROJECT" --format='value(projectNumber)') == 476816329871 ]]
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git archive "$QPIN" | tar -x -C "$work"
cd "$work"
export CLOUDSDK_CORE_PROJECT=$PROJECT CLOUDSDK_BILLING_QUOTA_PROJECT=$PROJECT GOOGLE_CLOUD_QUOTA_PROJECT=$PROJECT
# Retain live release settings, never print secrets or replace custom workflow policies.
gcloud functions describe api --gen2 --region "$REGION" --project "$PROJECT" --format=json >api.json
gcloud functions describe mimoAiHub --gen2 --region "$REGION" --project "$PROJECT" --format=json >hub.json
node --input-type=commonjs <<'NODE'
const fs=require("fs");
const env=p=>JSON.parse(fs.readFileSync(p)).serviceConfig.environmentVariables||{};
const api=env("api.json"),hub=env("hub.json");
if(api.QUIZER_PROD1_ENABLED!=="true"||hub.QUIZER_MIMO_NEXT!=="true")throw Error("Full release not active");
const settings={};
for(const source of [api,hub])for(const [k,v] of Object.entries(source)){
  if(!/^(QUIZER_[A-Z0-9_]+|ENFORCE_APP_CHECK|FUNCTIONS_REGION)$/.test(k))continue;
  if(k==="QUIZER_MIMO_POLICIES"){
    if(Object.keys(JSON.parse(v||"{}")).length)throw Error("Review custom Mimo policies before deployment");
    continue;
  }
  if(/KEY|SECRET|PASSWORD|DATABASE_URL|TOKEN/.test(k)||!/^[a-zA-Z0-9_.:/-]+$/.test(v))throw Error("Inspect configuration key "+k);
  if(settings[k]!=null&&settings[k]!==v)throw Error("Conflicting configuration "+k);
  settings[k]=v;
}
for(const flag of ["NEXT","TYPED_CHAT","TYPED_INTERACTIVE","BATCH_OUTPUTS"])if(settings["QUIZER_MIMO_"+flag]!=="true")throw Error("Missing production flag "+flag);
fs.writeFileSync("functions/.env.sat-quiz-fd317",Object.entries(settings).map(([k,v])=>k+"="+v+"\n").join(""),{mode:0o600});
NODE
rm api.json hub.json
stage=build
npm ci --no-audit --no-fund
npm ci --prefix functions --no-audit --no-fund
npm run prepare:backend
npm run verify:static
npm run build
for p in js/components/{shell,ui,action-menu,ai-chat-markdown,assistant,job-list}.js js/services/{quiz-pdf,mimo-chat,mimo-extraction}.js js/pages/{ai-studio,quiz}.js js/core/router.js functions/src/index.js functions/src/mimo/{ai-hub,batch,extraction,chat-jobs,quiz-pdf-source,capabilities,teacher-chat,draft-agent,memory-store,route-turn,quiz-read}.js functions/src/api/{accounts,quizzes}.js functions/src/jobs/sweeper.js functions/src/prod1/secondary-worker.js; do node --check "$p"; done
test -f dist/ai.html
test ! -d dist/functions
test ! -d dist/private
printf '%s\n' "$QPIN" >dist/release.txt
echo "FINAL_PATCH_PLAN_PASS $QPIN"
if [[ "$MODE" == --plan ]]; then
  echo "Router publication, live capabilities and indexes still require verification before rollout."
  exit 0
fi
stage=indexes
gcloud firestore indexes composite list --project "$PROJECT" --format=json | node scripts/release/check-indexes.mjs
stage=mimo-capabilities
curl -fsS --max-time 35 https://mimo-execution-993130348924.europe-west1.run.app/v1/capabilities |
  python3 -c 'import sys,json; d=json.load(sys.stdin)["run_api"]; sys.exit(0 if d.get("typed_flows_enabled") and d.get("document_jobs_enabled") else 1)'
stage=router-check
router_flags=()
if [[ "$MODE" == --apply-with-router-test ]]; then router_flags+=(--smoke); fi
node scripts/release/check-router.mjs "${router_flags[@]}"
stage=functions
fb(){ ./node_modules/.bin/firebase "$@" --project "$PROJECT" --non-interactive; }
PATCH_FUNCTIONS=(api processJob scheduledMaintenance mimoTeacherChat mimoAiHub mimoAiMemorySweep mimoQuizPdf mimoExtractStart mimoExtractStatus mimoExtractRetry mimoExtractImage mimoExtractList mimoBatchGetPage mimoBatchImage mimoBatchRetryFigure mimoBatchReviewPage mimoBatchPrepared mimoBatchStart mimoBatchList mimoBatchStatus mimoBatchReconcile mimoBatchRetryPage mimoBatchRetryDocument mimoBatchResumeBudget mimoBatchSweep)
ONLY=$(printf "functions:mathquiz:%s," "${PATCH_FUNCTIONS[@]}")
fb deploy --only "${ONLY%,}"
for fn in "${PATCH_FUNCTIONS[@]}"; do
  gcloud functions describe "$fn" --gen2 --region "$REGION" --project "$PROJECT" --format=json |
    python3 -c 'import json,sys; d=json.load(sys.stdin); e=d["serviceConfig"]["environmentVariables"]; sys.exit(0 if d["state"]=="ACTIVE" and e.get("QUIZER_MIMO_NEXT")=="true" and e.get("QUIZER_PROD1_ENABLED")=="true" else 1)'
done
echo "FINAL_PATCH_FUNCTIONS_PASS $QPIN"
stage=hosting
printf '%s\n' '{"hosting":{"site":"sat-quiz-fd317","public":"dist","ignore":["firebase.json","**/.*","**/node_modules/**"],"headers":[{"source":"/release.txt","headers":[{"key":"Cache-Control","value":"no-store"}]}]}}' >hosting.json
export FIREBASE_HOSTING_UPLOAD_CONCURRENCY="${FIREBASE_HOSTING_UPLOAD_CONCURRENCY:-4}"
fb deploy --config hosting.json --only hosting
[[ $(curl -fsS --retry 3 --max-time 30 "https://sat-quiz-fd317.web.app/release.txt?v=$QPIN") == "$QPIN" ]]
echo "FINAL_PATCH_PASS $QPIN"
