#!/usr/bin/env bash
# Run inside a clean revision checkout. No DB changes or model calls.
set -Eeuo pipefail
umask 077
MODE=${1:---plan}
[[ "$MODE" == --plan || "$MODE" == --apply ]] || exit 2
PROJECT=sat-quiz-fd317
MIMO_PROJECT=mimo-backend-513412
MIMO_BRANCH=revision/mimo-typed-flows-20261214
MIMO_PIN=8d7934d7545cfad58b7d455c198b2e8032e49c24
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
export PATH="$HOME/.local/node-v22.23.4/bin:$PATH"
if [[ $(node -p 'parseInt(process.versions.node)') -lt 22 ]]; then
  [[ -s "$HOME/.nvm/nvm.sh" ]] || fail "Node 22 required"
  source "$HOME/.nvm/nvm.sh"
  nvm install 22
fi
[[ $(gcloud projects describe "$PROJECT" --format='value(projectNumber)') == 476816329871 ]] || fail "Quizer project"
[[ $(gcloud projects describe "$MIMO_PROJECT" --format='value(projectNumber)') == 993130348924 ]] || fail "Mimo project"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git archive "$QPIN" | tar -x -C "$work"
cd "$work"
export CLOUDSDK_CORE_PROJECT=$PROJECT CLOUDSDK_BILLING_QUOTA_PROJECT=$PROJECT GOOGLE_CLOUD_QUOTA_PROJECT=$PROJECT
for secret in QUIZER_NEON_DATABASE_URL QUIZER_BANK_CURSOR_KEY QUIZER_MIMO_PROJECT_KEY; do
  gcloud secrets describe "$secret" --project "$PROJECT" --format='value(name)' >/dev/null
done
stage=private-repository
if command -v gh >/dev/null && gh auth status >/dev/null 2>&1; then
  gh repo clone azmath25/mimo-backend "$work/private" -- --depth=1 --single-branch --branch "$MIMO_BRANCH"
else
  git clone --depth=1 --single-branch --branch "$MIMO_BRANCH" https://github.com/azmath25/mimo-backend.git "$work/private"
fi
[[ $(git -C private rev-parse HEAD) == "$MIMO_PIN" ]] || fail "Mimo revision changed"
mimo_release(){
  (cd private; export CLOUDSDK_CORE_PROJECT=$MIMO_PROJECT CLOUDSDK_BILLING_QUOTA_PROJECT=$MIMO_PROJECT GOOGLE_CLOUD_QUOTA_PROJECT=$MIMO_PROJECT
   python3 deployment/quizer-simple-release-cloudshell.py "$1")
}
stage=mimo-plan
mimo_release --plan
stage=quizer-configuration
gcloud functions describe api --gen2 --region "$REGION" --project "$PROJECT" --format=json >api.json
gcloud functions describe mimoAiHub --gen2 --region "$REGION" --project "$PROJECT" --format=json >hub.json
node --input-type=commonjs <<'NODE'
const fs=require("fs");
const env=p=>JSON.parse(fs.readFileSync(p)).serviceConfig.environmentVariables||{};
const api=env("api.json"),hub=env("hub.json");
if(api.QUIZER_PROD1_ENABLED!=="true")throw Error("Production backend not enabled");
const settings={};
for(const source of [api,hub])for(const [k,v] of Object.entries(source)){
  if(!/^(QUIZER_[A-Z0-9_]+|ENFORCE_APP_CHECK|FUNCTIONS_REGION)$/.test(k))continue;
  if(k==="QUIZER_MIMO_POLICIES"){
    if(Object.keys(JSON.parse(v||"{}")).length)throw Error("Review existing custom Mimo pricing and routes before replacing them");
    continue;
  }
  if(/KEY|SECRET|PASSWORD|DATABASE_URL|TOKEN/.test(k)||!/^[a-zA-Z0-9_.:/-]+$/.test(v))throw Error("Inspect configuration key "+k);
  if(settings[k]!=null&&settings[k]!==v)throw Error("Conflicting configuration "+k);
  settings[k]=v;
}
for(const flag of ["NEXT","TYPED_CHAT","TYPED_INTERACTIVE","BATCH_OUTPUTS"])settings["QUIZER_MIMO_"+flag]="true";
fs.writeFileSync("functions/.env.sat-quiz-fd317",Object.entries(settings).map(([k,v])=>k+"="+v+"\n").join(""),{mode:0o600});
NODE
rm api.json hub.json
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
npm ci --no-audit --no-fund
npm ci --prefix functions --no-audit --no-fund
npm run prepare:backend
npm run verify:static
npm run build
test -f dist/ai.html && test -f dist/ai/quiz.html && test -f dist/js/components/chat-diagram.js || fail "Missing frontend files"
[[ ! -e dist/functions && ! -e dist/private ]] || fail "Unexpected build content"
echo "$QPIN" >dist/release.txt
fb(){ ./node_modules/.bin/firebase "$@" --project "$PROJECT" --non-interactive; }
fb hosting:sites:list >/dev/null
fb functions:list >/dev/null
echo "NEXT_PLAN_PASS quizer=$QPIN mimo=$MIMO_PIN"
if [[ $MODE == --plan ]]; then exit 0; fi
stage=indexes
fb deploy --only firestore:indexes
# Wait until all required job queries are usable. Existing unrelated indexes stay intact.
for attempt in {1..40}; do
  gcloud firestore indexes composite list --project "$PROJECT" --format=json >indexes.json
  if node --input-type=commonjs <<'NODE'
const live=require("./indexes.json"),needed=require("./firebase/firestore.indexes.json").indexes.filter(i=>i.collectionGroup.startsWith("mimo"));
const key=i=>i.fields.filter(f=>f.fieldPath!=="__name__").map(f=>f.fieldPath+":"+f.order).join(",");
const missing=needed.filter(i=>!live.some(v=>v.name.includes("/collectionGroups/"+i.collectionGroup+"/")&&v.queryScope===i.queryScope&&key(v)===key(i)&&v.state==="READY"));
if(missing.length){console.log("Indexes pending",missing.length);process.exit(1)}
NODE
  then break; fi
  [[ $attempt != 40 ]] || fail "Indexes still building. Retry later."
  sleep 15
done
stage=mimo-rollout
mimo_release --apply
curl -fsS --max-time 35 https://mimo-execution-993130348924.europe-west1.run.app/v1/capabilities |
  python3 -c 'import sys,json; d=json.load(sys.stdin)["run_api"]; sys.exit(0 if d.get("typed_flows_enabled") and d.get("document_jobs_enabled") else 1)'
stage=quizer-functions
targets=$(sed -nE 's/^export const ([A-Za-z0-9_]+) ?=.*/functions:mathquiz:\1/p' functions/src/index.js |paste -sd, -)
[[ "$targets" == *functions:mathquiz:api,* && "$targets" == *functions:mathquiz:mimoAiHub,* && "$targets" == *functions:mathquiz:mimoBatchSweep,* ]] || fail "Incomplete function set"
fb deploy --only "$targets"
for fn in api mimoAiHub mimoBatchStart mimoAiMemorySweep; do
  gcloud functions describe "$fn" --gen2 --region "$REGION" --project "$PROJECT" --format=json |
    python3 -c 'import json,sys; d=json.load(sys.stdin); e=d["serviceConfig"]["environmentVariables"]; sys.exit(0 if d["state"]=="ACTIVE" and e.get("QUIZER_MIMO_NEXT")=="true" and e.get("QUIZER_PROD1_ENABLED")=="true" else 1)'
done
stage=hosting
printf '%s\n' '{"hosting":{"site":"sat-quiz-fd317","public":"dist","ignore":["firebase.json","**/.*","**/node_modules/**"],"headers":[{"source":"/release.txt","headers":[{"key":"Cache-Control","value":"no-store"}]}]}}' >hosting.json
fb deploy --config hosting.json --only hosting
[[ $(curl -fsS --retry 2 --max-time 25 "https://sat-quiz-fd317.web.app/release.txt?v=$QPIN") == "$QPIN" ]] || fail "Check hosting release marker"
echo "NEXT_RELEASE_PASS https://sat-quiz-fd317.web.app/ai.html"
