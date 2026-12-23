import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {cpSync,readFileSync,writeFileSync,mkdtempSync,rmSync,symlinkSync,existsSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const script = name => readFileSync(join(root, "scripts/release", name), "utf8");

test("Hosting retry prepares a fresh archive before loading the router and never deploys functions", t => {
  const text = script("hosting-only-cloudshell.sh");
  const steps = text.split("\n");
  const prepare = steps.indexOf("npm run prepare:backend");
  const check = steps.indexOf("node scripts/release/check-router.mjs");
  assert.ok(prepare >= 0 && prepare < check);
  assert.ok(check < steps.indexOf("npm run build"));
  assert.match(text, /firebase deploy --only hosting /);
  assert.doesNotMatch(text, /--smoke|--only functions/);

  // Never load the working tree's generated functions/shared or invoke gcloud.
  const dir = mkdtempSync(join(tmpdir(), "quizer-hosting-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  for (const part of ["package.json","shared","scripts/sync-functions-shared.mjs",
      "scripts/release/check-router.mjs","functions/package.json","functions/src"]) {
    cpSync(join(root,part),join(dir,part),{recursive:true});
  }
  for (const path of ["node_modules","functions/node_modules"]) {
    if (existsSync(join(root,path))) symlinkSync(join(root,path),join(dir,path),"junction");
  }
  assert.ok(!existsSync(join(dir, "functions/shared")));
  execFileSync(process.execPath, ["scripts/sync-functions-shared.mjs"], {cwd:dir});
  execFileSync(process.execPath, ["--input-type=module", "-e",
    'import {checkRouter} from "./scripts/release/check-router.mjs"; if(typeof checkRouter!=="function") process.exit(1)'], {cwd:dir});
});

test("Cloud Shell bounds concurrent Hosting uploads on the normal and retry paths", () => {
  for (const name of ["next-cloudshell.sh", "hosting-only-cloudshell.sh"]) {
    const text = script(name);
    const bound = text.indexOf('export FIREBASE_HOSTING_UPLOAD_CONCURRENCY="${FIREBASE_HOSTING_UPLOAD_CONCURRENCY:-2}"');
    assert.ok(bound >= 0 && bound < text.indexOf("--only hosting"), name);
  }
});

test("the Firebase review rollout validates the pinned graph offline without republishing", t => {
  const sh=script("document-review-cloudshell.sh");
  const check="node scripts/release/check-router.mjs --check-quiz-review-pin";
  assert.ok(sh.includes(check)&&sh.indexOf(check)<sh.indexOf("fb deploy"));
  assert.doesNotMatch(sh,/--publish-|--smoke/);
  const dir=mkdtempSync(join(tmpdir(),"review-release-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const graph="scripts/release/quiz-review-v3.json";
  for(const path of ["package.json","shared","scripts/sync-functions-shared.mjs",
    "scripts/release/check-router.mjs",graph,"functions/package.json","functions/src"])
    cpSync(join(root,path),join(dir,path),{recursive:true});
  const run=args=>execFileSync(process.execPath,args,{cwd:dir,env:{PATH:""},encoding:"utf8",stdio:"pipe"});
  run(["scripts/sync-functions-shared.mjs"]);
  const verify=()=>run(check.split(" ").slice(1));
  assert.match(verify(),/LOCAL_REVIEW_PIN_PASS qnext_quiz_audit 3/);
  writeFileSync(join(dir,graph),"{}");
  assert.throws(verify,/Review graph changed/);
});
