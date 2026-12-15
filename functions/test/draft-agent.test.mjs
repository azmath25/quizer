import test from "node:test";
import assert from "node:assert/strict";
import {createAiHub} from "../src/mimo/ai-hub.js";
import {convertPages} from "../src/mimo/private-draft.js";
import {compareCandidates} from "../src/mimo/document-quality.js";
import {applyPlan} from "../../js/services/draft-plan.js";
import {DEFAULT_SETTINGS} from "../shared/schema.js";

const auth={uid:"owner",token:{email_verified:true}};
const threadId="08f8dd81-7c5b-45e2-92ee-fd3dc8f2e17c",requestId="request_1234567890123456";
const draft={version:4,title:"Week 1",itemOrder:["a","b"],settings:DEFAULT_SETTINGS};
const questions=["a","b"].map(itemId=>({itemId,problemId:"p"+itemId,problemRevisionId:"r"+itemId,points:1,
  content:{type:"open",statementLatex:"Original "+itemId,answerMode:"auto"},grading:{acceptedAnswers:["2"]}}));
const target={id:"quiz1"};
function setup(){
  const records=new Map([["roles/owner",{role:"teacher"}]]);
  const db={doc:key=>({key,get:async()=>({exists:records.has(key),data:()=>records.get(key)}),
    set:async value=>records.set(key,value),delete:async()=>records.delete(key)}),
    runTransaction:async fn=>fn({get:ref=>ref.get(),set:(ref,value)=>ref.set(value),update:(ref,patch)=>Object.assign(records.get(ref.key),patch)})};
  const quiz={ownerId:"owner",lifecycle:"active"};
  const hub=createAiHub({db,memoryStore:{getThread:async()=>({messages:[]}),saveTurn:async()=>({threadId})},
    dispatch:async()=>({data:{quiz,draft,questions}}),createChat:()=>async({data},binding)=>{
      assert.equal(binding.costLimitUsd,.05);
      assert.deepEqual(JSON.parse(data.context).questions.map(q=>q.number),[2]);
      return {reply:'[{"op":"edit","number":2,"points":2}]'};
    }});
  return {quiz,records,run:data=>hub({auth,data})};
}
test("owner-only draft plan receives just the requested content and returns its version",async()=>{
  const {run,quiz}=setup(),request={action:"draft.plan",requestId,quizId:"quiz1",numbers:[2],message:"change score"};
  assert.equal((await run(request)).version,4);
  quiz.ownerId="other";
  await assert.rejects(run(request),e=>e.code==="ROLE_REQUIRED");
});
test("draft link survives a thread read, then can be detached",async()=>{
  const {run}=setup();
  assert.equal((await run({action:"draft.link",requestId,quizId:"quiz1"})).threadId,threadId);
  assert.equal((await run({action:"chat.get",threadId})).linked.id,"quiz1");
  await run({action:"draft.link",threadId,quizId:null});
  assert.equal((await run({action:"chat.get",threadId})).linked,undefined);
});
test("partial import snapshots only acknowledged completed pages once",async()=>{
  const {run,records}=setup(),jobId="a".repeat(64);
  const job={uid:"owner",state:"attention",autoDraft:true,target:"quiz",pages:[{number:1,state:"completed"},{number:2,state:"attention"}]};
  records.set("mimoBatchJobs/"+jobId,job);
  const action="draft.partial";
  await assert.rejects(run({action,jobId,numbers:[2]}));
  assert.deepEqual(await run({action,jobId,numbers:[1]}),{omitted:[2]});
  assert.deepEqual(job.partialPages,[1]);assert.equal(job.draftStatus,"pending");
  await assert.rejects(run({action,jobId,numbers:[1]}));
});
test("approve once, save once, and undo via a version-pinned inverse",async()=>{
  const writes=[];
  const deps={current:()=>true,approve:()=>true,api:async(action,payload)=>{
    if(action==="getQuizDraft")return {draft,items:questions};
    if(action==="getQuizDraftItems")return {items:[questions[0]]};
    writes.push([action,payload]);
    if(action==="createProblem")return {problemId:"new",revisionId:"rev"};
    return {draftVersion:5,itemIdMap:{[payload.itemOrder.at(-1)]:"added"}};
  }};
  const plan={version:4,ops:[{op:"edit",number:1,statement:"Compute 1+2",answer:"3",solution:"Add one.",points:4},
    {op:"move",number:1,to:2},{op:"remove",number:2},{op:"settings",durationSeconds:1800},
    {op:"add",statement:"Compute 2+2",answer:"4"}]};
  await applyPlan(target,plan,{...deps,approve:()=>false});
  await assert.rejects(applyPlan(target,{...plan,version:3},deps),/changed/);
  assert.equal(writes.length,0);
  const result=await applyPlan(target,plan,deps);
  assert.deepEqual(writes.map(x=>x[0]),["createProblem","createProblem","saveQuizDraft"]);
  assert.equal(writes[2][1].expectedDraftVersion,4);
  assert.equal(result.undo.expectedDraftVersion,5);
  assert.deepEqual(result.undo.removeItemIds,["added"]);
  assert.equal(result.undo.patch.settings.durationSeconds,1200);
  assert.equal(result.undo.upsertItems[1].clientKey,result.undo.itemOrder[1]);
  assert.equal(questions[0].content.statementLatex,"Original a");
});
const q={printed_number:"3",statement_latex:"Find x.",question_type:"short_answer",options:[],answer:"2",
  has_figure:false,figure_description:null,diagram_requires_reconstruction:false,continuation:"complete",
  review_required:false,review_reasons:[],uncertain_spans:[]};
const row=(n,patch)=>({page:{schema:"mimo.extracted_page.v1",quality_status:"pass",questions:[{...q,...patch}],
  source:{document_id:"doc",source_artifact_id:"source",page_artifact_id:null,page_number:n,page_count:3,sha256:"a".repeat(64)}}});
test("only complementary adjacent fragments join, with an explicit QA note",async()=>{
  const a=row(1,{continuation:"continues_next_page",answer:null});
  const b=row(2,{continuation:"continued_from_previous_page",statement_latex:"Assume x+1=3."});
  const result=await convertPages([a,b],"Quiz",assert.fail);
  assert.equal(result.items.length,1);assert.match(result.qualityIssues[0].reason,/Joined pages/);
  assert.equal(b.page.questions.length,1);
  b.page.source.page_number=3;
  await assert.rejects(convertPages([a,b],"Quiz",assert.fail),e=>e.review);
});
test("a failed diagram does not erase the completed one",async()=>{
  const r=row(1,{has_figure:true,figure_description:"Two triangles",diagram_requires_reconstruction:true,
    statement_latex:"Find x. \\includegraphics{a.png} \\includegraphics{b.png}"});
  r.figures=[{alias:"a.png",question_index:1,status:"completed"},{alias:"b.png",question_index:1,status:"failed"}];
  const result=await convertPages([r],"Quiz",async(_,f)=>{assert.equal(f.alias,"a.png");return "ast_good";});
  assert.equal(result.items[0].content.questionAssetBindings["a.png"],"ast_good");
  assert.deepEqual(result.missingFigures[0].missing,["b.png"]);
  assert.match(result.items[0].content.statementLatex,/Diagram required/);
});
test("answer disagreement marks the affected question",()=>{
  const result=compareCandidates(row(1,{}).page,row(1,{answer:"3"}).page);
  assert.equal(result.quality_status,"review_required");
  assert.match(result.questions[0].review_reasons[0],/Answer differs/);
});
test("preview handoff binds only an owned quiz after the background job succeeds",async()=>{
  const {records,run}=setup();
  const job={requestedBy:"other",kind:"import",status:"running",input:{bankOnly:false}};
  records.set("jobs/abc",job);
  const link={action:"draft.link",threadId,importJobId:"abc"};
  await assert.rejects(run(link));
  job.requestedBy="owner";
  await run(link);
  const get=()=>run({action:"chat.get",threadId});
  assert.equal((await get()).pendingDraft,true);
  job.status="succeeded";job.result={quizId:"quiz1"};
  records.set("quizzes/quiz1",{ownerId:"owner",lifecycle:"active",title:"Week 1"});
  assert.equal((await get()).linked.id,"quiz1");
});
test("twenty proposed edits read all originals once and cancellation creates no problems",async()=>{
  const items=Array.from({length:20},(_,i)=>({...questions[0],itemId:"item_"+i}));
  let reads=0;
  const result=await applyPlan(target,{version:4,ops:items.map((_,i)=>({number:i+1,op:"edit",statement:"Find "+i}))},{
    current:()=>true,approve:()=>false,api:async(action,body)=>{
      if(action==="getQuizDraft")return {draft:{...draft,itemOrder:items.map(q=>q.itemId)},items};
      assert.equal(action,"getQuizDraftItems");reads++;
      assert.deepEqual(body.itemIds,items.map(q=>q.itemId));
      return {items:[...items].reverse()};
    }
  });
  assert.equal(result,undefined);
  assert.equal(reads,1);
});
