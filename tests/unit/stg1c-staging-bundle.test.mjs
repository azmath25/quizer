import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {fileURLToPath} from "node:url";
import {firebaseConfig as staging}
  from "../../config/firebase.staging.js";
import {auditStagingBundle} from "../../scripts/staging/stg2-frontend-audit.mjs";

const source=new URL("../../js/firebase-config.js",import.meta.url);
const root=fileURLToPath(new URL("../../",import.meta.url));

test("STG1-C public staging config exactly matches independently verified Firebase app",()=>{
  assert.equal(staging.projectId,"quizer-staging-az26");
  assert.equal(staging.appId,"1:509423933910:web:bce54427cd2e87af076c77");
  assert.equal(staging.authDomain,"quizer-staging-az26.firebaseapp.com");
  assert.equal(staging.storageBucket,"quizer-staging-az26.firebasestorage.app");
  assert.equal(staging.messagingSenderId,"509423933910");
  assert.match(staging.apiKey,/^AIza/);
  assert.equal("privateKey" in staging,false);
});
test("STG1-C production source remains unchanged; no staging config in default build",()=>{
  const production=readFileSync(source,"utf8");
  const defaultBuild=readFileSync(
    new URL("../../scripts/build.mjs",import.meta.url),"utf8");
  assert.match(production,/sat-quiz-fd317/);
  assert.doesNotMatch(production,/quizer-staging-az26/);
  assert.doesNotMatch(defaultBuild,/firebase\.staging/);
  assert.doesNotMatch(defaultBuild,/config\//);
});
test("STG1-C explicit offline staging build replaces only distribution config",(t)=>{
  // A test run must never replace the current release with a staging bundle.
  const work=mkdtempSync(join(tmpdir(),"quizer-stage-"));
  t.after(()=>rmSync(work,{recursive:true,force:true}));
  for (const path of [
    "scripts/build.mjs","scripts/build-staging.mjs","config/firebase.staging.js",
    "frontend/src","frontend/package.json","frontend/package-lock.json",
    "frontend/tsconfig.json","frontend/vite.config.mjs",
    "assets","js","shared","examples",...readdirSync(root).filter(n=>n.endsWith(".html")),
  ]) cpSync(join(root,path),join(work,path),{recursive:true});
  const modules=join(root,"frontend","node_modules");
  if (existsSync(join(modules,"vite","package.json")))
    symlinkSync(modules,join(work,"frontend","node_modules"),"junction");
  const buildScript=join(work,"scripts","build-staging.mjs");
  const dist=join(work,"dist");
  const built=path=>readFileSync(join(dist,path),"utf8");
  const before=readFileSync(source,"utf8");
  const output=execFileSync(process.execPath,[buildScript],{
    // The staging build now includes TypeScript and the Vite release bundle.
    cwd:work,encoding:"utf8",timeout:120000,
  });
  assert.match(output,/NOT deployed/);
  const distConfig=built("js/firebase-config.js");
  assert.match(distConfig,/quizer-staging-az26/);
  assert.doesNotMatch(distConfig,/sat-quiz-fd317/);
  assert.equal(readFileSync(source,"utf8"),before);
  assert.ok(built("index.html").includes("js/app.js"));
  assert.match(built("index.html"),/assets\/css\/system\.css/);
  assert.doesNotMatch(built("index.html"),/fonts\.googleapis|fonts\.gstatic/);
  assert.match(built("assets/css/system.css"),/\.qx-logo/);
  assert.match(built("js/components/shell.js"),/qx-logo/);
  for(const page of ["home","catalog","login","activity","teaching","quiz","quiz-editor","ai-studio",
    "profile","access","guide","problems","problem-edit","quiz-manage","admin","results"]){
    const js=built("js/pages/"+page+".js");
    assert.match(js,/\.\.\/interface\//,page);
    assert.doesNotMatch(js,/@(?:app|controller)\//,page);
  }
  const audit=auditStagingBundle(dist);
  assert.equal(audit.stagingProject,"quizer-staging-az26");
  assert.equal(audit.generatedBundleAudited,true);
  assert.equal(audit.readyToDeploy,false);
  assert.equal(audit.cloudBackendVerified,false);
  assert(audit.filesScanned>20);
});
