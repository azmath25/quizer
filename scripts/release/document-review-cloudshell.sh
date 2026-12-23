#!/usr/bin/env bash
# Run from a Quizer checkout with the full release SHA as the first argument.
set -Eeuo pipefail
umask 077
stage=preflight
trap 'echo "STOP $stage line $LINENO" >&2' ERR
pin=${1:?missing release SHA}
[[ "$pin" =~ ^[0-9a-f]{40}$ && $(git rev-parse "$pin^{commit}") == "$pin" ]]
project=sat-quiz-fd317
region=europe-west1
export CLOUDSDK_CORE_PROJECT=$project CLOUDSDK_BILLING_QUOTA_PROJECT=$project GOOGLE_CLOUD_QUOTA_PROJECT=$project
export PATH="$HOME/.local/node-v22.23.4/bin:$PATH"
if ! node -e 'process.exit(Number(process.versions.node.split(".")[0])>=22?0:1)' 2>/dev/null; then
  source "$HOME/.nvm/nvm.sh"
  nvm install 22
fi
[[ $(gcloud projects describe "$project" --format='value(projectNumber)') == 476816329871 ]]
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git archive "$pin" | tar -xf - -C "$work"
cd "$work"
current=$(curl -fsS --retry 3 --max-time 25 "https://sat-quiz-fd317.web.app/release.txt?before=$pin")
if [[ "$current" != c2e51e887a383844c41522ca5e6a78b8fc50f0f0 && "$current" != "$pin" ]]; then
  echo "Hosting advanced to $current. Stopping before any change." >&2
  exit 1
fi
stage=mimo-ledger
gcloud run services describe mimo-worker --project mimo-backend-513412 --region "$region" --format=json |
  python3 -c 'import json,sys
s=json.load(sys.stdin)
traffic=[t for t in s["status"]["traffic"] if t.get("percent",0)>0]
if len(traffic)!=1 or traffic[0].get("percent")!=100: sys.exit("Review split worker traffic")
rev=traffic[0]["revisionName"]
if rev!="mimo-worker-00048-xef" and (rev!=s["status"].get("latestReadyRevisionName") or not s["spec"]["template"]["spec"]["containers"][0]["image"].endswith(":e52f7efdce9a")): sys.exit("Check worker compatibility for "+rev)
print("Mimo worker",rev)'
stage=configuration
describe(){ gcloud functions describe "$1" --gen2 --region "$region" --project "$project" --format=json; }
targets=(api processJob scheduledMaintenance mimoAiHub mimoBatchList mimoBatchStatus mimoBatchSweep)
mkdir check
for fn in "${targets[@]}"; do describe "$fn" >"check/$fn.json"; done
node --input-type=commonjs <<'NODE'
const fs=require("fs"),settings={};
for(const file of fs.readdirSync("check")){
  const env=JSON.parse(fs.readFileSync("check/"+file)).serviceConfig.environmentVariables||{};
  for(const [k,v] of Object.entries(env)){
    if(!/^(QUIZER_[A-Z0-9_]+|ENFORCE_APP_CHECK|FUNCTIONS_REGION)$/.test(k)||k==="QUIZER_MIMO_FINAL_REVIEW")continue;
    if(k==="QUIZER_MIMO_POLICIES"&&!Object.keys(JSON.parse(v||"{}")).length)continue;
    if(/KEY|SECRET|PASSWORD|DATABASE_URL|TOKEN/.test(k)||!/^[a-zA-Z0-9_.:/-]+$/.test(v)||
       (settings[k]!=null&&settings[k]!==v))throw Error("Check live setting "+k);
    settings[k]=v;
  }
}
for(const k of ["QUIZER_PROD1_ENABLED","QUIZER_MIMO_NEXT","QUIZER_MIMO_REVIEWED"])
  if(settings[k]!=="true")throw Error("Missing production setting "+k);
settings.QUIZER_MIMO_FINAL_REVIEW="true";
fs.writeFileSync("functions/.env.sat-quiz-fd317",Object.entries(settings).map(([k,v])=>k+"="+v+"\n").join(""),{mode:0o600});
NODE
stage=build
npm ci --no-audit --no-fund
npm ci --prefix functions --no-audit --no-fund
npm run prepare:backend
# The v3 graph and its project grant were verified in Mimo before this release.
# Never republish or require the database owner's credentials during a Firebase rollout.
stage=review-pin
node scripts/release/check-router.mjs --check-quiz-review-pin
stage=build
npm run verify:static
node --test functions/test/quiz-review.test.mjs tests/unit/labeled-choices.test.mjs
npm run build
test -s dist/js/components/question-review.js
test -s dist/ai.html
test ! -d dist/functions
printf '%s\n' "$pin" >dist/release.txt
fb(){ ./node_modules/.bin/firebase "$@" --project "$project" --non-interactive; }
for fn in "${targets[@]}"; do
  stage="deploy-$fn"
  echo "Deploying $fn"
  if ! fb deploy --only "functions:mathquiz:$fn"; then
    gcloud functions describe "$fn" --gen2 --project "$project" --region "$region" --format='yaml(state,stateMessages,buildConfig.build,serviceConfig.revision)' || true
    echo "STOP $stage" >&2
    exit 1
  fi
  stage="verify-$fn"
  describe "$fn" | node --input-type=commonjs -e '
    const fs=require("fs"),live=JSON.parse(fs.readFileSync(0,"utf8"));
    const expected=require("node:util").parseEnv(fs.readFileSync("functions/.env.sat-quiz-fd317","utf8"));
    if(live.state!=="ACTIVE"||Object.entries(expected).some(([k,v])=>live.serviceConfig.environmentVariables[k]!==v))
      throw Error("Check function state and settings");
    if(process.argv[1]==="mimoBatchSweep"){
      const keys=live.serviceConfig.secretEnvironmentVariables.map(s=>s.key);
      for(const k of ["QUIZER_MIMO_PROJECT_KEY","QUIZER_BANK_CURSOR_KEY","QUIZER_NEON_DATABASE_URL"])
        if(!keys.includes(k))throw Error("Missing sweep binding "+k);
    }' "$fn"
done
stage=hosting
printf '%s\n' '{"hosting":{"site":"sat-quiz-fd317","public":"dist","ignore":["firebase.json","**/.*","**/node_modules/**"],"headers":[{"source":"/release.txt","headers":[{"key":"Cache-Control","value":"no-store"}]}]}}' >hosting.json
export FIREBASE_HOSTING_UPLOAD_CONCURRENCY=2
fb deploy --config hosting.json --only hosting
for host in sat-quiz-fd317.web.app math-quiz.xyz; do
  stage="verify-$host"
  ok=false
  for i in {1..8}; do
    if [[ $(curl -fsS --max-time 25 "https://$host/release.txt?v=$pin-$i") == "$pin" ]] &&
      curl -fsS --max-time 25 "https://$host/js/components/question-review.js?v=$pin" | cmp -s - dist/js/components/question-review.js; then
      ok=true
      break
    fi
    sleep 5
  done
  "$ok"
  echo "VERIFIED https://$host $pin"
done
stage=github-pages
pages=repos/azmath25/quizer/pages
if command -v gh >/dev/null && gh auth status --hostname github.com >/dev/null 2>&1 &&
   gh api "$pages" >check/pages.json &&
   node -e 'const p=require("./check/pages.json");process.exit(!p.cname&&p.html_url==="https://azmath25.github.io/quizer/"?0:1)' &&
   gh api --method DELETE "$pages" --silent; then
  echo "GitHub Pages disabled for azmath25/quizer"
else
  echo "Check https://github.com/azmath25/quizer/settings/pages and unpublish if still online."
fi
echo "QUIZER_RELEASE_PASS $pin"
