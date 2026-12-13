// Q02, Q05. Compare equal work (all text questions available for preview).
// Local Firestore only. The pinned revision port is in memory, so this does
// not estimate production network, sign-in, Neon or browser rendering time.
import assert from "node:assert/strict";
import {performance} from "node:perf_hooks";
import {initializeApp} from "../functions/node_modules/firebase-admin/lib/esm/app/index.js";
import {getFirestore} from "../functions/node_modules/firebase-admin/lib/esm/firestore/index.js";
import {createProd1DraftReader} from "../functions/src/prod1/draft-reader.js";
import {dispatch} from "../functions/src/router.js";
assert.match(process.env.FIRESTORE_EMULATOR_HOST||"",/^(localhost|127\.0\.0\.1):\d+$/);
initializeApp({projectId:"demo-mathquiz-v2"});
const db=getFirestore(),uid="bench_teacher";
const actor={uid,role:"teacher",accountStatus:"active",emailVerified:true};
const auth={uid,token:{email:"bench@example.test",email_verified:true}};
const reader=createProd1DraftReader({enabled:true,db,resolveActor:async()=>actor,
  resolveProblemOrigin:async()=>"neon_revision",
  resolveProblemOrigins:async({problemIds})=>problemIds.map(()=>"neon_revision"),
  neonReader:{getProblemForTeacher:async()=>assert.fail("unexpected fallback"),
    getProblemBatchForTeacher:async({pins})=>pins.map(pin=>({...pin,
      problem:{ownerId:uid,lifecycle:"active"},content:{statementLatex:"Solve $2x=4$.",type:"open",options:[]},
      grading:{acceptedAnswers:["2"]}}))}});
for(const count of [1,100]){
  const quizId="bench_"+count,root="quizzes/"+quizId;
  const ids=Array.from({length:count},(_,i)=>"i_"+i);
  const batch=db.batch();
  batch.set(db.doc("roles/"+uid),{role:actor.role,accountStatus:actor.accountStatus,version:1});
  batch.set(db.doc(root),{ownerId:uid,version:1,schemaVersion:2,lifecycle:"active"});
  batch.set(db.doc(root+"/drafts/current"),{version:1,itemOrder:ids});
  for(const itemId of ids)batch.set(db.doc(root+"/draftItems/"+itemId),{itemId,problemId:"p_"+itemId,problemRevisionId:"v_"+itemId,points:1});
  await batch.commit();
  const samples={paged:[],snapshot:[]};
  for(let trial=0;trial<=20;trial++){
    for(const mode of trial%2?["paged","snapshot"]:["snapshot","paged"]){
      const start=performance.now(),responses=[];
      if(mode==="paged"){
        responses.push((await dispatch(db,auth,{apiVersion:2,action:"getQuizDraft",quizId})).data);
        for(let i=0;i<count;i+=5)responses.push(await reader.getItems({auth,quizId,itemIds:ids.slice(i,i+5)}));
      }else responses.push(await reader.snapshot({auth,quizId}));
      const bytes=responses.reduce((sum,r)=>sum+Buffer.byteLength(JSON.stringify(r)),0);
      const elapsed=performance.now()-start;
      const questions=mode==="paged"?responses.slice(1).flatMap(r=>r.items):responses[0].questions;
      assert.deepEqual(questions.map(row=>row.itemId),ids);
      if(trial)samples[mode].push({elapsed,bytes,calls:responses.length});
    }
  }
  for(const [mode,rows] of Object.entries(samples)){
    const sorted=rows.map(r=>r.elapsed).sort((a,b)=>a-b);
    const percentile=p=>+sorted[Math.ceil(p*sorted.length)-1].toFixed(1);
    // Any error above exits nonzero instead of excluding a failed sample.
    console.log(JSON.stringify({count,mode,samples:rows.length,p50ms:percentile(.5),p95ms:percentile(.95),
      calls:rows[0].calls,bytes:rows[0].bytes,errors:0}));
  }
}
await db.terminate();
