import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {suggestQuestion,parseSuggestion,parseReport,finalCheck} from "../src/mimo/quiz-review.js";
import {sweepDrafts} from "../src/mimo/private-draft.js";
import {createBatchService} from "../src/mimo/batch.js";
import {createAiHub} from "../src/mimo/ai-hub.js";

const uid="teacher",auth={uid,token:{email_verified:true}},jobId="a".repeat(64);
const docId="12345678-1234-4111-8111-123456789012",runId="12345678-1234-4111-8111-123456789013";
const job={jobId,uid,target:"quiz",state:"ready_review",autoDraft:true,quizId:"q1",orchestrator:"mimo",
  mimoDocumentId:docId,contentType:"application/pdf",totalUsd:1,finalCheck:{status:"pending"},draftStatus:"ready",draftNextAt:1};
const data={quizId:"q1",itemId:"i1",revision:"r1",requestId:"request1234567890"};
const row={itemId:"i1",problemId:"p1",problemRevisionId:"r1",points:1,content:{statementLatex:"1+1?",
  options:[{id:"secret_a",textLatex:"2"},{id:"secret_b",textLatex:"3"}],questionAssetBindings:{}},
  grading:{correctOptionId:"secret_b",explanationLatex:""}};
const report={checked:[1],findings:[{number:1,issue:"Incorrect key",fix:"Use A"}]};
function fixture(){
  const calls=[],dbjob=structuredClone(job);
  const ref={get:async()=>({exists:true,data:()=>dbjob})};
  const query={where:()=>query,limit:()=>query,get:async()=>({docs:[{ref}]})};
  const db={collection:()=>query,doc:path=>path.startsWith("roles/")?{get:async()=>({exists:true,data:()=>({role:"teacher"})})}:ref,
    runTransaction:fn=>fn({get:r=>r.get(),update:(r,patch)=>Object.assign(dbjob,patch)})};
  const deps={db,dbjob,auth,calls,projectKey:"server_only_project_key_at_least_32_chars",
    account:async()=>({uid,emailVerified:true}),fail:code=>{throw Error(code);},
    dispatch:async(_,req)=>({data:req.action==="getQuizDraftItems"?{items:[row]}:{
      quiz:{ownerId:uid,lifecycle:"active"},draft:{version:4,itemOrder:["i1"]},items:[row],
      ...(req.includeContent?{questions:[row]}:{})}}),
    fetchImpl:async(url,opts)=>{
      calls.push({url,...opts});
      return Response.json({id:runId,version:3,status:opts.method==="POST"?"queued":"completed",
        output:opts.method==="POST"?null:{exports:{reply:JSON.stringify(report)}}});
    }};
  return deps;
}

test("one-question review sends only the owner snapshot with letter aliases and never writes",async()=>{
  const deps=fixture();
  const send=async({data},binding)=>{
    assert.equal(binding.workflowId,"qnext_quiz_audit");assert.equal(binding.version,3);
    assert.equal(binding.costLimitUsd,0.10);
    assert.equal(JSON.parse(data.context).question.key,"B");
    assert.doesNotMatch(data.context,/secret_|teacher|itemId|problemId/);
    return {reply:JSON.stringify({reason:"Check arithmetic.",key:"A",op:"publish"})};
  };
  const result=await suggestQuestion({...deps,send},data);
  assert.deepEqual(result,{reason:"Check arithmetic.",key:"A"});
  assert.deepEqual(deps.dbjob,job);
  for(const bad of [{revision:"old"},{itemId:"other"},{diagram:"unowned.png"}])
    await assert.rejects(suggestQuestion(deps,{...data,...bad}),/DRAFT_CHANGED|INVALID_IMAGE_ASSET/);
  await assert.rejects(suggestQuestion({...deps,auth:{uid:"other"}},data),/ROLE_REQUIRED/);
  const handle=createAiHub({...deps,createChat:()=>send});
  await assert.rejects(handle({auth,data:{action:"question.suggest",...data,model:"forged"}}),/INVALID_FIELDS/);
});

test("review rejects truncated coverage, unknown keys, changed option counts and lost references",()=>{
  const source={statement:"[Diagram required]",options:["2","3"]};
  for(const bad of [{statement:"New question"},{options:["x"]},{key:"C"},{solution:"\\includegraphics{bad.png}"}])
    assert.throws(()=>parseSuggestion(JSON.stringify({reason:"ok",...bad}),source));
  for(const checked of [[1],[1,1],[0,2],[1,3]])
    assert.throws(()=>parseReport(JSON.stringify({...report,checked}),2));
  assert.throws(()=>parseReport(JSON.stringify({...report,findings:[{number:2,issue:"x",fix:"y"}]}),1));
});

test("document final check shares Mimo's four-part budget key, polls without another charge and redacts run id",async t=>{
  const prev=process.env.QUIZER_MIMO_FINAL_REVIEW;
  t.after(()=>{if(prev===undefined)delete process.env.QUIZER_MIMO_FINAL_REVIEW;else process.env.QUIZER_MIMO_FINAL_REVIEW=prev;});
  process.env.QUIZER_MIMO_FINAL_REVIEW="true";
  const deps=fixture(),{calls,dbjob}=deps;
  await sweepDrafts(deps);
  assert.equal(dbjob.finalCheck.status,"running");
  const first=calls[0],payload=JSON.parse(first.body);
  assert.equal(first.headers["Idempotency-Key"],"doc:"+docId+":audit:1");
  assert.equal(payload.cost_limit_usd,0.10);assert.equal(payload.cost_mode,"hard");
  assert.equal(payload.background,true);assert.equal(payload.version,3);
  assert.equal(JSON.parse(payload.input).authorized_context.questions.length,1);
  dbjob.draftNextAt=1;
  await sweepDrafts(deps);
  assert.deepEqual(calls.map(c=>c.method),["POST","GET"]);
  assert.equal(dbjob.draftNextAt,null);
  assert.equal(dbjob.draftStatus,"ready");
  const result=await createBatchService(deps).status({auth,data:{jobId}});
  assert.deepEqual(result.reviewReport,{version:4,count:1,findings:report.findings});
  assert.equal(result.reviewStatus,"complete");
  assert.ok(!JSON.stringify(result).includes(runId));
});

test("partial, unbudgeted and exhausted imports never request a paid audit",async()=>{
  const deps=fixture();
  for(const bad of [{removed:true},{omittedPages:[2]},{mimoDocumentId:null},{totalUsd:0.5},
    {orchestrator:"legacy",contentType:"image/png",reservedUsd:1}])
    assert.ok(["skipped","budget"].includes((await finalCheck({...job,...bad},deps)).status));
  assert.equal(deps.calls.length,0);
  await finalCheck({...job,orchestrator:"legacy",contentType:"image/png",reservedUsd:0.3},deps);
  assert.equal(deps.calls[0].headers["Idempotency-Key"],"quizer-image-audit-"+jobId);
});

test("review graph pins the registered 3.8 model without the Lite task router or fallback",()=>{
  const g=JSON.parse(readFileSync(new URL("../../scripts/release/quiz-review-v3.json",import.meta.url)));
  assert.equal(g.workflow_id,"qnext_quiz_audit");assert.equal(g.version,3);
  const ai=g.nodes.filter(n=>n.type==="ai");
  assert.equal(ai.length,1);assert.equal(ai[0].config.model_id,"gemini_test");
  assert.equal(ai[0].config.task_kind,undefined);assert.deepEqual(ai[0].config.fallback_model_ids,[]);
});

test("the scheduled review can read the hybrid draft with the existing PROD1 bindings",()=>{
  const entry=readFileSync(new URL("../src/index.js",import.meta.url),"utf8");
  const sweep=entry.split("export const mimoBatchSweep=onSchedule({")[1].split("},async()=>")[0];
  assert.match(sweep,/secrets:\[\.\.\.extractionSecrets,\.\.\.PROD1_BOUND_SECRETS\]/);
});
