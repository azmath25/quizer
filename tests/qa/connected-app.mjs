// Run under emulators:exec with Auth, Firestore and Storage. Serve only the
// built app and its actual callable handler, with disposable demo accounts.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {fileURLToPath} from "node:url";
import {readFile} from "node:fs/promises";
const project="demo-mathquiz-v2";
assert.equal(process.env.GCLOUD_PROJECT,project);
for(const [name,port] of Object.entries({FIREBASE_AUTH_EMULATOR_HOST:9099,FIRESTORE_EMULATOR_HOST:8080,FIREBASE_STORAGE_EMULATOR_HOST:9199}))
  assert.equal(process.env[name],"127.0.0.1:"+port);
assert.notEqual(process.env.QUIZER_PROD1_ENABLED,"true");
process.env.STORAGE_BUCKET=project+".appspot.com";
process.env.FIREBASE_CONFIG=JSON.stringify({projectId:project,storageBucket:process.env.STORAGE_BUCKET});
const {api}=await import("../../functions/src/index.js");
const {seed}=await import("../../scripts/seed-emulators.mjs");
const data=await seed();
const express=createRequire(new URL("../../functions/package.json",import.meta.url))("express");
const backend=express();
backend.use(express.json({limit:"2mb"}));
// The trigger emulator is absent. Run the actual worker once when a test
// client polls a new asset job in this isolated, disposable demo project.
const {runJob}=await import("../../functions/src/jobs/worker.js");
const {getFirestore}=await import("../../functions/node_modules/firebase-admin/lib/esm/firestore/index.js");
// Exercise actual pinned result reads separately from browser download plumbing.
// No Cloud Run credentials or paid requests are needed.
const {assembleAttempt}=await import("../../functions/src/mimo/saved-quiz.js");
const {makeQuizPdfSource}=await import("../../functions/src/mimo/quiz-pdf-source.js");
const {dispatch}=await import("../../functions/src/router.js");
const {bucket}=await import("../../functions/src/api/assets.js");
const db=getFirestore();
const attemptPdf=await assembleAttempt({attemptId:data.attemptId},{
  auth:{uid:"qa_student",token:{email:"student@example.test",email_verified:true}},
  db,bucket,dispatch:(auth,request)=>dispatch(db,auth,request),
});
assert.ok(attemptPdf.questions.length);
assert.ok(makeQuizPdfSource(attemptPdf).source.includes(attemptPdf.title));
console.log("PASS assemble submitted attempt using emulator result pages");
const processed=new Set();
backend.all("/"+project+"/europe-west1/api",async(req,res,next)=>{
  const {action,jobId}=req.body?.data||{};
  try{
    if(action==="getJob"&&jobId&&!processed.has(jobId)){
      processed.add(jobId);await runJob(getFirestore(),jobId);
    }
    next();
  }catch(error){next(error);}
},api);
const dist=fileURLToPath(new URL("../../dist/",import.meta.url));
const app=express();
const config=await readFile(dist+"js/app-config.js","utf8");
assert.match(config,/enabled: false/);
app.get("/js/app-config.js",(_,res)=>res.type("js").send(config.replace("enabled: false","enabled: true")));
app.get("/js/firebase-config.js",(_,res)=>res.type("js").send("export const firebaseConfig={projectId:'demo-mathquiz-v2'};"));
app.use(express.static(dist));
const servers=[backend.listen(5001,"127.0.0.1"),app.listen(4173,"127.0.0.1")];
try{
  await Promise.all(servers.map(server=>once(server,"listening")));
  const child=spawn("python",["tests/qa/connected-app.py"],{stdio:"inherit",env:{...process.env,
    QA_QUIZ:data.quizzes[0].id,QA_GEOMETRY:data.quizzes[1].id,QA_ATTEMPT:data.attemptId}});
  const [code]=await once(child,"exit");
  process.exitCode=code??1;
}finally{
  servers.forEach(server=>server.close());
  const {getApps}=await import("../../functions/node_modules/firebase-admin/lib/esm/app/index.js");
  await Promise.all(getApps().map(app=>app.delete()));
}
