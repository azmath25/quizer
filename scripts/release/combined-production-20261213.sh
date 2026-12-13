#!/usr/bin/env bash
# One operator command. Existing projects only; no new database, no rules changes.
set -Eeuo pipefail
umask 077
PROJECT=sat-quiz-fd317
MIMO_PROJECT=mimo-backend-513412
REGION=europe-west1
BRANCH=release/ai-full-test-20261213
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"
[[ "$(git branch --show-current)" == "$BRANCH" ]] || { echo "Use the release branch."; exit 2; }
[[ "$(git remote get-url origin)" == *azmath25/quizer* ]] || exit 2
[[ -z "$(git status --porcelain)" ]] || { echo "Release checkout must be clean."; exit 2; }
[[ "$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')" == 476816329871 ]] || exit 2
[[ "$(gcloud projects describe "$MIMO_PROJECT" --format='value(projectNumber)')" == 993130348924 ]] || exit 2
for secret in QUIZER_NEON_DATABASE_URL QUIZER_BANK_CURSOR_KEY QUIZER_MIMO_PROJECT_KEY; do
  gcloud secrets describe "$secret" --project "$PROJECT" --format='value(name)' >/dev/null
done
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
# Preserve the production flags without printing configuration values.
gcloud functions describe api --gen2 --region "$REGION" --project "$PROJECT" --format=json > "$work/api.json"
node - "$work/api.json" <<'NODE'
const fs=require("fs"),e=JSON.parse(fs.readFileSync(process.argv[2],"utf8")).serviceConfig.environmentVariables||{};
if(e.QUIZER_PROD1_ENABLED!=="true")throw Error("Existing hybrid production is not enabled; stop rather than change architecture.");
const allowed=/^(QUIZER_[A-Z0-9_]+|ENFORCE_APP_CHECK|FUNCTIONS_REGION)$/;
const known=/^(FIREBASE_CONFIG|GCLOUD_PROJECT|GOOGLE_CLOUD_PROJECT|GCP_PROJECT|FUNCTION_[A-Z0-9_]+|K_[A-Z0-9_]+|X_GOOGLE_[A-Z0-9_]+|PORT|LOG_EXECUTION_ID|EVENTARC_[A-Z0-9_]+|GOOGLE_[A-Z0-9_]+)$/;
const config=[];
for(const [k,v] of Object.entries(e)){
  if(!allowed.test(k)){if(!known.test(k))throw Error("Unrecognized environment key "+k+"; preserve it manually before release.");continue;}
  if(/KEY|SECRET|PASSWORD|DATABASE_URL|TOKEN/.test(k))throw Error("Unexpected sensitive dotenv key "+k);
  if(!/^[a-zA-Z0-9_.:/-]+$/.test(v))throw Error("Non-simple environment value for "+k);
  if(!["QUIZER_TIKZ_COMPILER_URL","QUIZER_PDF_COMPILER_URL"].includes(k))config.push(k+"="+v);
}
fs.writeFileSync("functions/.env.sat-quiz-fd317",config.join("\n")+"\n",{mode:0o600});
NODE
# Reuse existing isolated compiler. Provision only if absent.
if ! gcloud run services describe mimo-pdf-compiler --project "$MIMO_PROJECT" --region "$REGION" --format='value(status.url)' >/dev/null 2>&1; then
  git clone --quiet --single-branch --branch main https://github.com/azmath25/mimo-backend.git "$work/mimo-backend"
  (cd "$work/mimo-backend"; CLOUDSDK_CORE_PROJECT="$MIMO_PROJECT" python3 deployment/direct-prod-pdf-compiler.py --apply)
fi
# Use the exact private service URLs. Never make either compiler public.
for service in mimo-compiler mimo-pdf-compiler; do
  gcloud run services get-iam-policy "$service" --project "$MIMO_PROJECT" --region "$REGION" --format=json > "$work/iam.json"
  gcloud run services describe "$service" --project "$MIMO_PROJECT" --region "$REGION" --format=json > "$work/service.json"
  SERVICE="$service" node - "$work/iam.json" "$work/service.json" <<'NODE'
const fs=require("fs"),iam=JSON.parse(fs.readFileSync(process.argv[2])),svc=JSON.parse(fs.readFileSync(process.argv[3]));
if((iam.bindings||[]).some(b=>(b.members||[]).some(m=>m==="allUsers"||m==="allAuthenticatedUsers")))throw Error("Compiler must remain private");
if(svc.metadata?.annotations?.["run.googleapis.com/invoker-iam-disabled"]==="true")throw Error("Compiler IAM disabled");
const expected=process.env.SERVICE==="mimo-compiler"?"mimo-compiler-runtime":"mimo-pdf-compiler-runtime";
if(svc.spec?.template?.spec?.serviceAccountName!==expected+"@mimo-backend-513412.iam.gserviceaccount.com")throw Error("Compiler runtime identity mismatch");
if(!svc.status?.conditions?.some(x=>x.type==="Ready"&&x.status==="True"))throw Error("Compiler is not ready");
const url=svc.status.url;
if(!/^https:\/\/mimo-(?:pdf-)?compiler-[a-z0-9-]+(?:\.europe-west1|\.a)\.run\.app$/.test(url))throw Error("Unexpected private compiler URL");
fs.appendFileSync("functions/.env.sat-quiz-fd317",(process.env.SERVICE==="mimo-compiler"?"QUIZER_TIKZ_COMPILER_URL":"QUIZER_PDF_COMPILER_URL")+"="+url+"\n");
NODE
done
# Firebase Gen2 default runtime identity. Restrict invocation to this identity.
SA=476816329871-compute@developer.gserviceaccount.com
gcloud iam service-accounts describe "$SA" --project "$PROJECT" >/dev/null
for service in mimo-compiler mimo-pdf-compiler; do
  gcloud run services add-iam-policy-binding "$service" --project "$MIMO_PROJECT" --region "$REGION" --member "serviceAccount:$SA" --role roles/run.invoker --quiet >/dev/null
done
npm ci --no-audit --no-fund
npm ci --prefix functions --no-audit --no-fund
npm run prepare:backend
# No full test workflow: build only and deploy the selected changed functions.
npm run build
./node_modules/.bin/firebase deploy --project "$PROJECT" --non-interactive --only 'functions:mathquiz:api,functions:mathquiz:mimoAiHub,functions:mathquiz:mimoExtractStatus,functions:mathquiz:mimoCompileDocument'
# The existing Hosting site receives both editions. Core remains distinct.
git clone --quiet --single-branch --branch perf/quizer-latency-20261213 https://github.com/azmath25/quizer.git "$work/core"
[[ "$(git -C "$work/core" rev-parse HEAD)" == edb2178e3fff88a06325e6890b6e57dc6b0c6ce9 ]] || { echo "Core release head changed; stop before hosting."; exit 2; }
(cd "$work/core"; node scripts/build.mjs)
mkdir -p "$work/site/ai"
cp -a "$work/core/dist/." "$work/site/"
cp -a dist/. "$work/site/ai/"
printf 'Core: %s\nAI: %s\n' "$(git -C "$work/core" rev-parse HEAD)" "$(git rev-parse HEAD)" > "$work/site/release.txt"
# Explicit config targets the original site, not the user's default CLI project.
printf '{"hosting":{"site":"sat-quiz-fd317","public":"site","ignore":["firebase.json","**/.*","**/node_modules/**"]}}\n' > "$work/firebase.json"
./node_modules/.bin/firebase deploy --project "$PROJECT" --config "$work/firebase.json" --only hosting --non-interactive
printf '\nQuizer AI: https://sat-quiz-fd317.web.app/ai/\nCore: https://sat-quiz-fd317.web.app/\n'
