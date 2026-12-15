import test from 'node:test';
import assert from 'node:assert/strict';
import {historyPage} from '../src/mimo/job-history.js';
import {draftLinkSnapshot,draftPlan} from '../src/mimo/draft-agent.js';
import {compareCandidates} from '../src/mimo/document-quality.js';
import {convertPages} from '../src/mimo/private-draft.js';
import {chatJobs} from '../src/mimo/chat-jobs.js';
import {applyPlan,collectProposal} from '../../js/services/draft-plan.js';
import {editFromChat} from '../../js/services/chat-draft.js';
import {DEFAULT_SETTINGS} from '../shared/schema.js';
const current=()=>true,approve=current,target={id:"quiz1"},fail=code=>{throw Error(code)};
const request={requestId:"teacher_draft_012345",quizId:target.id,numbers:[],message:"Set each question to 2 points."};
function quiz(n){
  const items=Array.from({length:n},(_,i)=>({itemId:"q"+i,problemId:"p"+i,problemRevisionId:"v"+i,points:1,
    content:{type:"open",statementLatex:"Hesablayın $2+2$.",answerMode:"auto"},grading:{acceptedAnswers:["4"]}}));
  const draft={title:"Riyaziyyat",version:9,itemOrder:items.map(i=>i.itemId),settings:DEFAULT_SETTINGS},calls=[],writes=[];
  const api=async (action,body)=>{
    if(action==="getQuizDraft")return {draft,items};
    if(action==="getQuizDraftItems"){assert.ok(body.itemIds.length<=20);return {items:items.filter(q=>body.itemIds.includes(q.itemId))};}
    writes.push({action,body});
    return {draftVersion:10,itemIdMap:{}};
  };
  const propose=data=>draftPlan({auth:{uid:"owner"},data,fail,
    dispatch:async()=>({data:{draft,quiz:{ownerId:"owner"},questions:items,items}}),
    send:async req=>{
      assert.ok(Buffer.byteLength(JSON.stringify(req.data))<=11000);
      calls.push(req.data.requestId);
      const {questions}=JSON.parse(req.data.context);
      return {reply:JSON.stringify(questions.map(q=>({op:"edit",number:q.number,points:2})))};
    }});
  return {draft,items,calls,writes,api,propose};
}
const collect=(f,args=request)=>collectProposal(args,{request:f.propose,current,approve,progress:()=>{},sleep:async()=>{}});
test("60 questions use three distinct bounded calls and a single version-pinned save",async()=>{
  const f=quiz(60),plan=await collect(f);
  assert.equal(new Set(f.calls).size,3);
  const result=await applyPlan(target,plan,{api:f.api,current,approve});
  assert.equal(f.writes.length,1);
  assert.equal(f.writes[0].body.expectedDraftVersion,9);
  assert.equal(f.writes[0].body.upsertItems.length,60);
  assert.equal(result.undo.upsertItems.length,60);
});
test("61 rejects before inference but editing Q100 in a larger quiz is supported",async()=>{
  const f=quiz(61);
  await assert.rejects(collect(f),/DRAFT_SELECTION_LIMIT/);
  assert.equal(f.calls.length,0);
  assert.equal((await collect(quiz(100),{...request,numbers:[100]})).ops[0].number,100);
});
test("byte-aware split detects stale versions and never saves a partial proposal",async()=>{
  const f=quiz(12);
  f.items.forEach(q=>q.content.statementLatex="ə".repeat(700));
  const meta=await f.propose(request);
  assert.ok(meta.parts>1);
  assert.equal(f.calls.length,0);
  f.draft.version++;
  await assert.rejects(f.propose({...request,version:meta.version,part:0}),/DRAFT_CHANGED/);
  assert.deepEqual(f.writes,[]);
});
test("unchanged 20 questions do not ask for approval, create copies or save",async()=>{
  const f=quiz(20);
  await applyPlan(target,{version:9,ops:f.items.map((q,i)=>({op:"edit",number:i+1,answer:"4",points:1,statement:q.content.statementLatex}))},
    {api:f.api,current,approve:()=>assert.fail()});
  assert.deepEqual(f.writes,[]);
});
test("a literal substitution cannot remove a diagram marker or change a binding",async()=>{
  for(const before of ["[Diagram required]",String.raw`\includegraphics{figure.png}`]){
    const f=quiz(1);
    f.items[0].content.statementLatex+=" "+before;
    await assert.rejects(editFromChat({title:"",action:"replace",number:1,before,after:"see above"},target,null,
      {api:f.api,current,approve}),/diagram references/);
    assert.deepEqual(f.writes,[]);
  }
});
test("an identical second transcription cannot silently clear the first warning",async()=>{
  const q={printed_number:"3",statement_latex:"Find x.",question_type:"short_answer",options:[],answer:"2",
    has_figure:false,figure_description:null,diagram_requires_reconstruction:false,continuation:"complete",
    review_required:false,review_reasons:[],uncertain_spans:[]};
  const page={schema:"mimo.extracted_page.v1",questions:[q],quality_status:"pass",
    source:{document_id:"doc",source_artifact_id:"source",page_artifact_id:null,page_number:1,page_count:1,sha256:"a".repeat(64)}};
  const result=compareCandidates({...page,quality_status:"review_required",questions:[{...q,review_required:true,
    review_reasons:["Check number"],uncertain_spans:[{text:"x",reason:"Unclear"}]}]},page);
  assert.equal(result.quality_status,"review_required");
  assert.equal(result.questions[0].uncertain_spans.length,1);
  assert.match((await convertPages([{page:result}],"Quiz")).qualityIssues[0].reason,/Check number/);
});
test("review resumes through scheduler using original run and saves once without a second POST",async()=>{
  const id="bbbbbbbb-1111-2222-3333-aaaaaaaaaaaa",row={uid:"teacher",requestId:request.requestId,runId:id,
    status:"running",createdAt:0,message:"Find x",capability:"math.solve"};
  const doc={get:async()=>({data:()=>({...row})}),update:async patch=>Object.assign(row,patch)};
  const query={where:()=>query,limit:()=>query,get:async()=>({docs:[{ref:doc,data:()=>({...row})}]})};
  const db={collection:()=>query,doc:key=>key.startsWith("roles/")?{get:async()=>({data:()=>({role:"teacher"})})}:doc,
    runTransaction:async fn=>fn({get:d=>d.get(),update:(d,patch)=>Object.assign(row,patch)})};
  let clock=1000;
  const states=["waiting_for_review","waiting_for_review","running","completed"],saved=[];
  const jobs=chatJobs({db,store:()=>({getThread:async()=>({messages:saved.map(t=>({role:"assistant",requestId:t.requestId,content:t.reply}))}),saveTurn:async value=>saved.push(value)}),fail,now:()=>clock,
    projectKey:"test-only-fake-firebase-project-key",fetchImpl:async(url,opts)=>{
      assert.equal(opts.method,"GET");assert.ok(url.endsWith(id));return Response.json({id,status:states.shift(),output:{exports:{reply:"x=1"}}});
    }});
  await jobs.sweep();assert.equal(row.status,"waiting_for_review");assert.equal(row.message,"Find x");assert.ok(row.nextAt);
  clock+=2*86400000;
  await jobs.sweep();assert.equal(row.status,"waiting_for_review");
  await jobs.sweep();assert.equal(row.status,"running");
  await jobs.sweep();await jobs.read(row.uid,row.requestId);
  assert.equal(row.status,"completed");assert.equal(saved.length,1);assert.equal(row.message,null);assert.equal(row.nextAt,null);
});
test("older history uses an owned cursor even when timestamps are tied",async()=>{
  const rows=["a","b","c"].map(k=>({id:k.repeat(64),exists:true,data:()=>({uid:"teacher",createdAt:1})}));
  let start=0,limit;
  const query={where:()=>query,orderBy:()=>query,startAfter(anchor){start=rows.indexOf(anchor)+1;return query;},
    limit(n){limit=n;return query;},get:async()=>({docs:rows.slice(start,start+limit)})};
  const db={collection:()=>query,doc:key=>({get:async()=>rows.find(r=>key.endsWith(r.id))})};
  const page=(cursor,uid="teacher")=>historyPage(db,"jobs",uid,cursor,2,fail);
  const first=await page();
  assert.equal(first.before,rows[1].id);
  assert.deepEqual((await page(first.before)).docs,[rows[2]]);
  await assert.rejects(page(first.before,"other"),/JOB_NOT_FOUND/);
  await assert.rejects(page("../"),/INVALID_FIELDS/);
});
test("reopened reminders track order and remaining markers, including metadata-only snapshots",async()=>{
  const {items,draft}=quiz(22);
  items[0].content.statementLatex="[Diagram required] and [Diagram required]";
  draft.itemOrder.reverse();
  const dispatch=async(_,req)=>({data:req.action==="getQuizDraft"?{quiz:{ownerId:"u",lifecycle:"active"},draft}:
    {draftVersion:9,items:items.filter(i=>req.itemIds.includes(i.itemId))}});
  const read=()=>draftLinkSnapshot({uid:"u",dispatch,fail},"quiz1",[{itemId:"q0",page:3,description:"Triangle"}]);
  assert.deepEqual((await read()).issues,[{itemId:"q0",page:3,description:"Triangle",remaining:2,position:22}]);
  items[0].content.statementLatex="Done";
  assert.deepEqual((await read()).issues,[]);
});
