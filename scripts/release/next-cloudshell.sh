#!/usr/bin/env bash
# --apply may publish workflows. Reviewed activation probes Router v3 with a fixed idempotency key.
set -Eeuo pipefail
umask 077
MODE=${1:---plan}
retry=()
case "$MODE" in
  --plan|--apply|--hub-only) (( $# <= 1 )) || exit 2 ;;
  --resume-reviewed)
    (( $# == 1 )) || exit 2
    export QUIZER_MIMO_REVIEWED=true
    ;;
  --finish-dec22)
    original=86a65370921b4c426031f777a95180afeaae915d
    retry=(mimoBatchImage mimoBatchRetryFigure mimoBatchRetryPage mimoBatchReviewPage mimoBatchStatus mimoExtractImage mimoExtractList mimoExtractRetry mimoExtractStatus mimoTeacherChat)
    if (( $# > 1 )); then
      for name in "${@:2}"; do
        [[ " ${retry[*]} " == *" $name "* ]] || { echo "Unexpected retry target $name" >&2; exit 2; }
      done
      retry=("${@:2}")
    fi
    unset QUIZER_MIMO_REVIEWED
    ;;
  --resume-functions)
    (( $# >= 3 )) || { echo "Usage: --resume-functions ORIGINAL_SHA FUNCTION [FUNCTION ...]" >&2; exit 2; }
    original=$2
    retry=("${@:3}")
    ;;
  *) exit 2 ;;
esac
PROJECT=sat-quiz-fd317
MIMO_PROJECT=mimo-backend-513412
MIMO_BRANCH=revision/mimo-typed-flows-20261214
MIMO_PIN=e52f7efdce9ace468bd10e4e461d91db0364d398
BRANCH=revision/unified-quizer-20261214
REGION=europe-west1
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
fail(){ echo "STOP $*" >&2; exit 1; }
stage=preflight
trap 'echo "STOP $stage line $LINENO" >&2' ERR
[[ $(git branch --show-current) == "$BRANCH" && $(git rev-parse HEAD) == $(git rev-parse "origin/$BRANCH") ]] || fail "Use the revision checkout"
[[ $(git remote get-url origin) == *azmath25/quizer.git ]] || fail "Unexpected Git remote"
[[ -z $(git status --porcelain --untracked-files=no) ]] || fail "Tracked files changed"
QPIN=$(git rev-parse HEAD)
if [[ $MODE == --resume-functions || $MODE == --finish-dec22 ]]; then
  [[ $original =~ ^[0-9a-f]{40}$ ]] && git merge-base --is-ancestor "$original" HEAD ||
    fail "Original release commit missing from checkout"
  git diff --quiet "$original" HEAD -- . ':(exclude)scripts/release/next-cloudshell.sh' ||
    fail "Release content changed since the failed deploy"
  declare -A seen=()
  for fn in "${retry[@]}"; do
    [[ $fn =~ ^[a-zA-Z][a-zA-Z0-9_]*$ ]] && grep -Eq "^export const $fn ?=" functions/src/index.js ||
      fail "Unknown function $fn"
    [[ -z ${seen[$fn]:-} ]] || fail "Duplicate function $fn"
    seen[$fn]=1
  done
fi
export PATH="$HOME/.local/node-v22.23.4/bin:$PATH"
if [[ $(node -p 'parseInt(process.versions.node)') -lt 22 ]]; then
  [[ -s "$HOME/.nvm/nvm.sh" ]] || fail "Node 22 required"
  source "$HOME/.nvm/nvm.sh"
  nvm install 22
fi
[[ $(gcloud projects describe "$PROJECT" --format='value(projectNumber)') == 476816329871 ]] || fail "Quizer project"
if [[ $MODE != --hub-only ]]; then
  [[ $(gcloud projects describe "$MIMO_PROJECT" --format='value(projectNumber)') == 993130348924 ]] || fail "Mimo project"
fi
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git archive "$QPIN" | tar -x -C "$work"
cd "$work"
export CLOUDSDK_CORE_PROJECT=$PROJECT CLOUDSDK_BILLING_QUOTA_PROJECT=$PROJECT GOOGLE_CLOUD_QUOTA_PROJECT=$PROJECT
for secret in QUIZER_NEON_DATABASE_URL QUIZER_BANK_CURSOR_KEY QUIZER_MIMO_PROJECT_KEY; do
  gcloud secrets describe "$secret" --project "$PROJECT" --format='value(name)' >/dev/null
done
mimo_release(){
  (cd private; export CLOUDSDK_CORE_PROJECT=$MIMO_PROJECT CLOUDSDK_BILLING_QUOTA_PROJECT=$MIMO_PROJECT GOOGLE_CLOUD_QUOTA_PROJECT=$MIMO_PROJECT
   python3 deployment/quizer-simple-release-cloudshell.py "$1")
}
if [[ $MODE == --plan || $MODE == --apply ]]; then
  stage=private-repository
  if command -v gh >/dev/null && gh auth status >/dev/null 2>&1; then
    gh repo clone azmath25/mimo-backend "$work/private" -- --depth=1 --single-branch --branch "$MIMO_BRANCH"
  else
    git clone --depth=1 --single-branch --branch "$MIMO_BRANCH" https://github.com/azmath25/mimo-backend.git "$work/private"
  fi
  [[ $(git -C private rev-parse HEAD) == "$MIMO_PIN" ]] || fail "Mimo revision changed"
  stage=mimo-plan
  mimo_release --plan
fi
stage=quizer-configuration
gcloud functions describe api --gen2 --region "$REGION" --project "$PROJECT" --format=json >api.json
gcloud functions describe mimoAiHub --gen2 --region "$REGION" --project "$PROJECT" --format=json >hub.json
RELEASE_MODE="$MODE" node --input-type=commonjs <<'NODE'
const fs=require("fs");
const env=p=>JSON.parse(fs.readFileSync(p)).serviceConfig.environmentVariables||{};
const api=env("api.json"),hub=env("hub.json");
const hubOnly=process.env.RELEASE_MODE==="--hub-only";
if(api.QUIZER_PROD1_ENABLED!=="true")throw Error("Production backend not enabled");
if(hubOnly&&(hub.QUIZER_PROD1_ENABLED!=="true"||hub.QUIZER_MIMO_NEXT!=="true"))
  throw Error("Expected the existing production Mimo release");
if(process.env.RELEASE_MODE==="--finish-dec22"&&[api,hub].some(e=>
    e.QUIZER_MIMO_REVIEWED!=="true"||e.QUIZER_MIMO_NEXT!=="true"))
  throw Error("Both api and mimoAiHub must already be on the reviewed release");
const settings={};
for(const source of (hubOnly?[hub]:[api,hub]))for(const [k,v] of Object.entries(source)){
  if(!/^(QUIZER_[A-Z0-9_]+|ENFORCE_APP_CHECK|FUNCTIONS_REGION)$/.test(k))continue;
  if(k==="QUIZER_MIMO_POLICIES"){
    if(Object.keys(JSON.parse(v||"{}")).length)throw Error("Review existing custom Mimo pricing and routes before replacing them");
    continue;
  }
  if(/KEY|SECRET|PASSWORD|DATABASE_URL|TOKEN/.test(k)||!/^[a-zA-Z0-9_.:/-]+$/.test(v))throw Error("Inspect configuration key "+k);
  if(settings[k]!=null&&settings[k]!==v)throw Error("Conflicting configuration "+k);
  settings[k]=v;
}
if(!hubOnly)for(const flag of ["NEXT","TYPED_CHAT","TYPED_INTERACTIVE","BATCH_OUTPUTS"])settings["QUIZER_MIMO_"+flag]="true";
if(process.env.QUIZER_MIMO_REVIEWED!==undefined){
  if(hubOnly||process.env.RELEASE_MODE==="--resume-functions"||!["true","false"].includes(process.env.QUIZER_MIMO_REVIEWED))
    throw Error("Select a workflow set only for a full release or plan");
  settings.QUIZER_MIMO_REVIEWED=process.env.QUIZER_MIMO_REVIEWED;
}
fs.writeFileSync("functions/.env.sat-quiz-fd317",Object.entries(settings).map(([k,v])=>k+"="+v+"\n").join(""),{mode:0o600});
NODE
rm api.json hub.json
fb(){ ./node_modules/.bin/firebase "$@" --project "$PROJECT" --non-interactive; }
prepare_backend(){
  npm ci --no-audit --no-fund
  npm ci --prefix functions --no-audit --no-fund
  npm run prepare:backend
}
if [[ $MODE == --hub-only ]]; then
  stage=hub-build
  prepare_backend
  node --test --test-name-pattern="direct image chat" functions/test/unified-revision.test.mjs
  stage=hub-deploy
  fb deploy --only functions:mathquiz:mimoAiHub
  stage=hub-verify
  gcloud functions describe mimoAiHub --gen2 --region "$REGION" --project "$PROJECT" --format=json |
    node --input-type=commonjs -e '
      const fs=require("fs"), live=JSON.parse(fs.readFileSync(0,"utf8"));
      const expected=require("node:util").parseEnv(fs.readFileSync("functions/.env.sat-quiz-fd317","utf8"));
      if(live.state!=="ACTIVE"||Object.entries(expected).some(([k,v])=>live.serviceConfig.environmentVariables[k]!==v))
        throw Error("Verify mimoAiHub state and configuration");'
  echo "HUB_DEPLOY_PASS mimoAiHub $QPIN"
  exit 0
fi
for service in mimo-compiler mimo-pdf-compiler; do
  gcloud run services get-iam-policy "$service" --project "$MIMO_PROJECT" --region "$REGION" --format=json >iam.json
  gcloud run services describe "$service" --project "$MIMO_PROJECT" --region "$REGION" --format=json >svc.json
  SERVICE="$service" node --input-type=commonjs <<'NODE'
const svc=require("./svc.json"), iam=require("./iam.json"),name=process.env.SERVICE;
if(svc.metadata.annotations?.["run.googleapis.com/invoker-iam-disabled"]==="true"||
  iam.bindings?.some(b=>b.members.some(m=>["allUsers","allAuthenticatedUsers"].includes(m))))throw Error("Expected private compiler");
if(!svc.status.conditions.some(c=>c.type==="Ready"&&c.status==="True")||
  svc.spec.template.spec.serviceAccountName!==name+"-runtime@mimo-backend-513412.iam.gserviceaccount.com")throw Error("Check compiler runtime");
if(!iam.bindings?.some(b=>b.role==="roles/run.invoker"&&!b.condition&&b.members.includes("serviceAccount:476816329871-compute@developer.gserviceaccount.com")))throw Error("Missing Quizer invocation grant for "+name);
NODE
done
rm svc.json iam.json
stage=build
prepare_backend
npm run verify:static
npm run build
test -f dist/ai.html && test -f dist/ai/quiz.html && test -f dist/js/components/chat-diagram.js || fail "Missing frontend files"
[[ ! -e dist/functions && ! -e dist/private ]] || fail "Unexpected build content"
echo "$QPIN" >dist/release.txt
fb hosting:sites:list >/dev/null
fb functions:list >/dev/null
echo "NEXT_PLAN_PASS quizer=$QPIN mimo=$MIMO_PIN"
if [[ $MODE == --plan ]]; then echo "Router publication and live indexes are checked during apply."; exit 0; fi
stage=router-check
if grep -qx 'QUIZER_MIMO_REVIEWED=true' functions/.env.sat-quiz-fd317; then
  export QUIZER_MIMO_REVIEWED=true
else
  node scripts/release/check-router.mjs
fi
stage=indexes
if [[ $MODE == --apply ]]; then fb deploy --only firestore:indexes; fi
# Wait until all required job queries are usable. Existing unrelated indexes stay intact.
for attempt in {1..40}; do
  if gcloud firestore indexes composite list --project "$PROJECT" --format=json | node scripts/release/check-indexes.mjs
  then break; fi
  [[ $attempt != 40 ]] || fail "Indexes still building. Retry later."
  sleep 15
done
stage=mimo-rollout
if [[ $MODE == --apply ]]; then mimo_release --apply; fi
curl -fsS --max-time 35 https://mimo-execution-993130348924.europe-west1.run.app/v1/capabilities |
  python3 -c 'import sys,json; d=json.load(sys.stdin)["run_api"]; sys.exit(0 if d.get("typed_flows_enabled") and d.get("document_jobs_enabled") else 1)'
if [[ ${QUIZER_MIMO_REVIEWED:-false} == true ]]; then
  if [[ $MODE == --apply ]]; then
    stage=publish-reviewed
    REVIEWED_MIMO_SHA="$MIMO_PIN" node scripts/release/check-router.mjs --publish-reviewed
    stage=router-smoke
    node scripts/release/check-router.mjs --smoke
  elif [[ $MODE == --resume-reviewed || $MODE == --finish-dec22 ]]; then
    # Dec 22 release only. All 18 immutable graphs and grants were checked
    # directly in Neon. Require the exact verified manifest and live rollout.
    stage=verify-reviewed-rollout
    echo '2cc0b4570579a45e6e714ccc5d1eb1b1c4253d867804c5f0872dea06e932cdfb  scripts/release/reviewed-pins.json' | sha256sum -c -
    for revision in mimo-worker-00048-xef mimo-execution-00048-xud mimo-backend-git-00116-zom; do
      service=${revision%-*-*}
      gcloud run services describe "$service" --region "$REGION" --project "$MIMO_PROJECT" --format=json |
        python3 -c 'import json,sys
s=json.load(sys.stdin)["status"]
assert any(c["type"]=="Ready" and c["status"]=="True" for c in s["conditions"])
if sum(t.get("percent",0) for t in s["traffic"] if t.get("revisionName")==sys.argv[1])!=100:
    sys.exit("Unexpected traffic for "+sys.argv[1])' "$revision"
    done
    if [[ $MODE == --resume-reviewed ]]; then
    stage=router-smoke
    node --input-type=module <<'NODE'
import {execFileSync} from "node:child_process";
import {smokeRouter} from "./scripts/release/check-router.mjs";
let key;
try{
  key=execFileSync("gcloud",["secrets","versions","access","latest","--secret","QUIZER_MIMO_PROJECT_KEY","--project","sat-quiz-fd317"],
    {encoding:"utf8",timeout:30000,stdio:["ignore","pipe","inherit"]}).trim();
  if(!key)throw Error();
}catch{console.error("STOP reading Quizer project key");process.exit(1);}
try{
  await smokeRouter(key);
  console.log("ROUTER_V3_PASS");
}catch(e){
  console.error("STOP Router v3",/^MIMO_[A-Z_]+$/.test(e.code||"")?e.code:"unexpected router reply");
  process.exitCode=1;
}
NODE
    fi
  else
    node scripts/release/check-router.mjs
  fi
fi
stage=quizer-functions
targets=$(sed -nE 's/^export const ([A-Za-z0-9_]+) ?=.*/functions:mathquiz:\1/p' functions/src/index.js |paste -sd, -)
[[ "$targets" == *functions:mathquiz:api,* && "$targets" == *functions:mathquiz:mimoAiHub,* && "$targets" == *functions:mathquiz:mimoBatchSweep,* ]] || fail "Incomplete function set"
if [[ $MODE == --resume-functions || $MODE == --finish-dec22 ]]; then
  failed=()
  for fn in "${retry[@]}"; do
    stage="retry-$fn"
    echo "RETRY $fn"
    if ! fb deploy --only "functions:mathquiz:$fn"; then
      {
        echo "BEGIN DEPLOY DIAGNOSTICS $fn"
        gcloud functions describe "$fn" --gen2 --project "$PROJECT" --region "$REGION" \
          --format='yaml(state,stateMessages,updateTime,buildConfig.build,serviceConfig.revision)' || true
        gcloud run services describe "${fn,,}" --project "$PROJECT" --region "$REGION" \
          --format='yaml(status.conditions,status.latestCreatedRevisionName,status.latestReadyRevisionName)' || true
        gcloud logging read "protoPayload.status.code>0 AND (protoPayload.resourceName:\"/functions/$fn\" OR protoPayload.resourceName:\"/services/${fn,,}\")" \
          --project "$PROJECT" --freshness=4h --limit=4 --format='value(timestamp,protoPayload.status.code,protoPayload.status.message)' || true
        echo "END DEPLOY DIAGNOSTICS $fn"
      } >&2
      failed+=("$fn")
    fi
  done
  (( ${#failed[@]} == 0 )) || fail "Functions still failing: ${failed[*]}"
else
  fb deploy --only "$targets"
fi
verify=(api mimoAiHub mimoBatchStart mimoAiMemorySweep "${retry[@]}")
if [[ $MODE == --finish-dec22 ]]; then
  IFS=, read -ra verify <<< "${targets//functions:mathquiz:/}"
  (( ${#verify[@]} == 26 )) || fail "Unexpected Dec 22 function count"
fi
for fn in "${verify[@]}"; do
  stage="verify-$fn"
  gcloud functions describe "$fn" --gen2 --region "$REGION" --project "$PROJECT" --format=json |
    python3 -c 'import json,sys,os; d=json.load(sys.stdin); e=d["serviceConfig"]["environmentVariables"]; sys.exit(0 if e.get("QUIZER_MIMO_REVIEWED","false")==os.getenv("QUIZER_MIMO_REVIEWED","false") and d["state"]=="ACTIVE" and e.get("QUIZER_MIMO_NEXT")=="true" and e.get("QUIZER_PROD1_ENABLED")=="true" else 1)'
done
stage=hosting
printf '%s\n' '{"hosting":{"site":"sat-quiz-fd317","public":"dist","ignore":["firebase.json","**/.*","**/node_modules/**"],"headers":[{"source":"/release.txt","headers":[{"key":"Cache-Control","value":"no-store"}]}]}}' >hosting.json
export FIREBASE_HOSTING_UPLOAD_CONCURRENCY="${FIREBASE_HOSTING_UPLOAD_CONCURRENCY:-2}"
fb deploy --config hosting.json --only hosting
[[ $(curl -fsS --retry 2 --max-time 25 "https://sat-quiz-fd317.web.app/release.txt?v=$QPIN") == "$QPIN" ]] || fail "Check hosting release marker"
echo "NEXT_RELEASE_PASS https://sat-quiz-fd317.web.app/ai.html"

