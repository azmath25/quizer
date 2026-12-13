import test from "node:test";
import assert from "node:assert/strict";
import {validateProblem,byteSize} from "../../shared/schema.js";
import {createQuizerPrivateStartAndExport} from "../../functions/src/bundles/private-start-export.js";
import {preparePublishedBundle,makePublishedBundleManifest,BUNDLE_FORMAT,BUNDLE_CONTENT_TYPE} from "../../functions/src/bundles/published-bundle.js";
const auth={uid:"student_1",token:{email_verified:true}};
function fixture(n,{allowBack=true,attemptAllowBack=allowBack,large=false,resume=false,deny=false,snapshot=false}={}){
  const settings={durationSeconds:1200,shuffleQuestions:false,shuffleOptions:false,allowBack,penalty:0,scoreRelease:"immediate",solutionRelease:"manual"};
  const normalized=validateProblem({type:"open",answerMode:"auto",statementLatex:large?"x".repeat(12000):"Compute 2+2",options:[],defaultPoints:1,questionAssetBindings:{}},
    {correctOptionId:null,acceptedAnswers:["SECRET_ANSWER"],tolerance:0,explanationLatex:"SECRET_SOLUTION",rubricLatex:"",solutionAssetBindings:{}});
  const items=Array.from({length:n},(_,i)=>({itemId:"item_"+i,problemId:"problem_"+i,problemRevisionId:"rev_"+i,points:1,content:normalized.content,grading:normalized.grading}));
  const order=items.map(i=>i.itemId);
  const packed=preparePublishedBundle({format:BUNDLE_FORMAT,quizId:"quiz_1",revisionId:"qrv_1",revisionNumber:1,title:"Quiz",description:"",subject:"Math",difficulty:"",settings,itemOrder:order,itemCount:n,totalPoints:n,items});
  const revision={state:"ready",itemOrder:order,settings,bundle:makePublishedBundleManifest(packed,"901")};
  let reads=0,commits=0,revisionReads=0;
  const attempt={attemptId:"att_1",quizRevisionId:"qrv_1",status:"active",order:[...order].reverse(),currentFrontier:0,answeredCount:0,settings:{...settings,allowBack:attemptAllowBack}};
  const svc=createQuizerPrivateStartAndExport({enabled:true,
    preflightStart:async()=>({authorized:!deny,actorUid:auth.uid,quizId:"quiz_1",revisionId:"qrv_1",selectedItemIds:order,settingsSnapshot:settings,...(snapshot?{revisionSnapshot:revision}:{}),...(resume?{existingAttemptId:"att_1"}:{})}),
    commitStart:async({plan})=>{commits++;if(resume)assert.equal(plan,null);else assert.equal(plan.selected.length,n);return attempt;},
    loadRevision:async()=>{revisionReads++;return revision;},
    readPrivateObject:async({generation})=>{reads++;return {bytes:packed.bytes,generation,contentType:BUNDLE_CONTENT_TYPE};},
    authorizeExport:async()=>null,verifyExportAssets:async()=>false});
  return {start:()=>svc.start({firebaseAuth:auth,quizId:"quiz_1"}),attempt,get reads(){return reads},get commits(){return commits},get revisionReads(){return revisionReads}};
}
const questions=r=>[r.firstQuestion,...(r.initialQuestions??[])];
for(const n of [1,20,100,120])test("new backtracking attempt seeds "+Math.min(n,100)+" of "+n+" items with one object read",async()=>{
  const f=fixture(n),r=await f.start(),qs=questions(r);
  assert.equal(qs.length,Math.min(n,100));
  assert.deepEqual(qs.map(q=>q.itemId),f.attempt.order.slice(0,100));
  assert(qs.every(q=>q.answer.revision===0));
  assert(!/SECRET_ANSWER|SECRET_SOLUTION|acceptedAnswers|grading|published-bundles/.test(JSON.stringify(qs)));
  assert.equal(f.reads,1);assert.equal(f.commits,1);
});
test("no-back settings on either revision or committed attempt limit delivery to the first item",async()=>{
  for(const config of [{allowBack:false,attemptAllowBack:true},{allowBack:true,attemptAllowBack:false}]){
    const r=await fixture(20,config).start();assert.equal(questions(r).length,1);
  }
});
test("large start payload never exceeds the 1MB aggregate question budget",async()=>{
  const r=await fixture(100,{large:true}).start(),qs=questions(r);
  assert(qs.length>1&&qs.length<100);
  assert(qs.reduce((sum,q)=>sum+byteSize(q),0)<=1000000);
});
test("resume does not redownload protected content and denied start reads nothing",async()=>{
  const resume=fixture(20,{resume:true});assert.deepEqual(await resume.start(),resume.attempt);
  assert.equal(resume.reads,0);assert.equal(resume.commits,1);
  const denied=fixture(20,{deny:true});await assert.rejects(denied.start(),/Authorized pinned attempt/);
  assert.equal(denied.reads,0);assert.equal(denied.commits,0);
});


test("trusted preflight snapshot skips the duplicate revision read without skipping commit",async()=>{
  const f=fixture(1,{snapshot:true}),r=await f.start();
  assert.equal(questions(r).length,1);assert.equal(f.revisionReads,0);
  assert.equal(f.commits,1);assert.equal(f.reads,1);
  const old=fixture(1);await old.start();assert.equal(old.revisionReads,1);
});
