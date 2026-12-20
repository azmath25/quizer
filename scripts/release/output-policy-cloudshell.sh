#!/usr/bin/env bash
# Manual rollout after the Quizer assistant reply migration. No hosting, IAM or schema changes.
set -Eeuo pipefail
umask 077
case "${1:-}" in --apply|--plan) mode=$1;; *) echo "Choose --plan or --apply"; exit 2;; esac
stage=preflight
trap 'echo "STOP $stage line $LINENO" >&2' ERR
export PATH="$HOME/.local/node-v22.23.4/bin:$PATH"
[[ $(node -p 'parseInt(process.versions.node)') -ge 22 ]]
gh auth status >/dev/null 2>&1 || { echo 'Run gh auth login first'; exit 1; }
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
cd "$tmp"
q=sat-quiz-fd317
m=mimo-backend-513412
region=europe-west1
qpin=20428b1e1ea0abfe6f2e145b0b13a5011228df39
mpin=a2ae819b132dd0374044e336d8ad8338bd50d4e4
export CLOUDSDK_CORE_PROJECT=$q CLOUDSDK_BILLING_QUOTA_PROJECT=$q GOOGLE_CLOUD_QUOTA_PROJECT=$q
[[ $(gcloud projects describe "$q" --format='value(projectNumber)') == 476816329871 ]]
[[ $(gcloud projects describe "$m" --format='value(projectNumber)') == 993130348924 ]]
stage=checkout
gh repo clone azmath25/mimo-backend backend -- --depth=1 --single-branch --branch revision/mimo-typed-flows-20261214
[[ $(git -C backend rev-parse HEAD) == "$mpin" ]]
mkdir quizer
gh api "repos/azmath25/quizer/tarball/$qpin" | tar -xz --strip-components=1 -C quizer
rollout(){
  (cd "$tmp/backend"; export CLOUDSDK_CORE_PROJECT=$m CLOUDSDK_BILLING_QUOTA_PROJECT=$m GOOGLE_CLOUD_QUOTA_PROJECT=$m
   python3 deployment/quizer-simple-release-cloudshell.py "$1")
}
stage=mimo-preflight
rollout --plan
cd "$tmp/quizer"
stage=build
npm ci --no-audit --no-fund
npm ci --prefix functions --no-audit --no-fund
npm run prepare:backend
node --test functions/test/mimo-{memory-store,client,typed-chat,teacher-chat}.test.mjs
describe(){
  gcloud functions describe "$1" --gen2 --region "$region" --project "$q" --format=json
}
stage=config
targets=(mimoAiHub mimoTeacherChat mimoAiMemorySweep)
for fn in "${targets[@]}"; do
  describe "$fn" | node --input-type=commonjs -e '
    const fs=require("fs"),name=process.argv[1];
    const d=JSON.parse(fs.readFileSync(0,"utf8")),e=d.serviceConfig.environmentVariables||{};
    if(d.state!=="ACTIVE")throw Error("Function not active: "+name);
    if(name==="mimoAiHub"&&(e.QUIZER_PROD1_ENABLED!=="true"||e.QUIZER_MIMO_NEXT!=="true"))throw Error("Unexpected production flags");
    const lines=[];
    for(const [k,v] of Object.entries(e)){
      if(!/^(QUIZER_[A-Z0-9_]+|ENFORCE_APP_CHECK|FUNCTIONS_REGION)$/.test(k))continue;
      if(/KEY|SECRET|PASSWORD|DATABASE_URL|TOKEN/.test(k))throw Error("Review variable "+k);
      if(k==="QUIZER_MIMO_POLICIES"){
        JSON.parse(v||"{}");
        if(/[^a-zA-Z0-9_.,:{}" /-]/.test(v))throw Error("Check policy encoding");
        lines.push(k+"="+String.fromCharCode(39)+v+String.fromCharCode(39));
      }else{
        if(!/^[a-zA-Z0-9_.:/-]*$/.test(v))throw Error("Review variable "+k);
        lines.push(k+"="+v);
      }
    }
    fs.writeFileSync("../"+name+".env",lines.join("\n")+"\n",{mode:0o600});
  ' "$fn"
done
if [[ $mode == --plan ]]; then echo OUTPUT_POLICY_PLAN_PASS; exit 0; fi
for fn in "${targets[@]}"; do
  stage=$fn
  cp "../$fn.env" "functions/.env.$q"
  ./node_modules/.bin/firebase deploy --project "$q" --non-interactive --only "functions:mathquiz:$fn"
  describe "$fn" | node --input-type=commonjs -e '
    const fs=require("fs"),d=JSON.parse(fs.readFileSync(0,"utf8"));
    if(d.state!=="ACTIVE")throw Error("Inactive function");
    for(const line of fs.readFileSync(process.argv[1],"utf8").split("\n").filter(Boolean)){
      const i=line.indexOf("="),k=line.slice(0,i),v=line.slice(i+1).replace(/^\x27|\x27$/g,"");
      if(d.serviceConfig.environmentVariables[k]!==v)throw Error("Configuration changed: "+k);
    }
  ' "../$fn.env"
done
stage=mimo-rollout
rollout --apply
echo "OUTPUT_POLICY_DEPLOY_PASS $qpin $mpin"
