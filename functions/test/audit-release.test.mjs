import test from "node:test";
import assert from "node:assert/strict";
import {createAiHub} from "../src/mimo/ai-hub.js";
import {linkDoc} from "../src/mimo/draft-agent.js";
import {parseRoute,routeTurn} from "../src/mimo/route-turn.js";

const uid="owner",threadId="11111111-1111-4111-8111-111111111111",auth={uid,token:{email_verified:true}};
const fail=code=>{throw Error(code)};
const rid=n=>"request_read_test_"+n;
const noAI=()=>assert.fail("unexpected model or metadata call");
test("local parser handles follow-ups, named reads and explicit source without any model",async()=>{
  for(const [message,n,title,source] of [
    ["Show published\tquestion 17 from Functions quiz",17,"Functions","published"],
    ["Show question 17 from published Functions quiz",17,"Functions","published"],
    ["Functions quizində 17-ci sualı göstər",17,"Functions"],
    ["18-ci sualı göstər",18,""],["Read Q18 from the draft",18,"","draft"],
  ]){
    const actual=await routeTurn(auth,{message,requestId:rid(n)},noAI,fail,noAI);
    assert.deepEqual(actual,{action:"read",number:n,title,...(source?{source}:{})});
  }
});
test("attachment and edit routing fails closed for malformed outputs",()=>{
  for(const [data,kind] of [
    [{action:"plan",numbers:[],title:""},"image"],[{action:"image",number:3,title:""},"pdf"],
    [{action:"workflow",capability:"image.understand"},"pdf"],
    [{action:"read",title:"A",number:7,quizId:"injected"},null],
    [{action:"read",title:"A",number:101},null],
    [{action:"read",number:4,title:"A"},"image"]
  ])assert.throws(()=>parseRoute(JSON.stringify(data),fail,kind),/MIMO_INVALID_RESPONSE/);
  assert.equal(parseRoute('{"action":"image","title":"","number":3}',fail,"image").number,3);
});

function fixture(){
  const quiz={ownerId:uid,lifecycle:"active",publishedRevisionId:"pub"};
  const draft={title:"Functions",version:7,itemOrder:Array.from({length:60},(_,i)=>"i"+(i+1))};
  const items=draft.itemOrder.map(itemId=>({itemId,problemId:"problem_"+itemId,problemRevisionId:"revision"}));
  const records=new Map([["roles/"+uid,{role:"teacher"}],["quizzes/functions",quiz]]);
  const db={doc:key=>({key,get:async()=>({exists:records.has(key),data:()=>records.get(key)})}),
    collection:()=>({where:()=>({limit:()=>({get:async()=>({size:0,docs:[]})})})}),
    runTransaction:fn=>fn({get:ref=>ref.get(),set:({key},patch,opt)=>records.set(key,opt?.merge?{...records.get(key),...patch}:patch)})};
  const ref=linkDoc(db,uid,threadId).key;
  records.set(ref,{id:"edit",version:2});
  const messages=[];
  const memoryStore={getThread:async(user,id)=>{assert.equal(user,uid);assert.equal(id,threadId);return {messages:structuredClone(messages)}},
    saveTurn:async t=>{messages.push({role:"assistant",content:t.reply,requestId:t.requestId,capability:t.capability});return {threadId}}};
  const dispatch=async(_,data)=>{
    assert.equal(data.quizId,"functions");
    if(data.action==="getQuizDraft")return {data:{quiz,draft,items}};
    assert.equal(data.action,"getQuizDraftItems");
    const row=items.find(i=>i.itemId===data.itemIds[0]);
    return {data:{items:[{...row,content:{statementLatex:"Draft "+row.itemId,options:[{textLatex:"Choice"}],
      questionAssetBindings:{diagram:"figure_1"}},grading:{key:"hidden"}}]}};
  };
  const hub=createAiHub({db,memoryStore,dispatch,createChat:()=>noAI});
  const run=data=>hub({auth,data:{threadId,...data}});
  const read=(number,extra={})=>run({action:"draft.read",message:"Show Q"+number,number,requestId:rid(number),...extra});
  return {ref,read,quiz,draft,run,records,messages};
}

test("Q17 to Q18 across reload preserves the edit target, options and bound diagram without grading",async()=>{
  const {ref,read,run,records,quiz,messages}=fixture();
  const first=await read(17,{quizId:"functions"});
  assert.match(first.reply,/Draft i17/);assert.match(first.reply,/A\) Choice/);
  assert.doesNotMatch(first.reply,/hidden/);
  assert.deepEqual((await run({action:"chat.get"})).messages[0].figures.assetIds,["figure_1"]);
  assert.match((await read(18)).reply,/Draft i18/);
  assert.equal(records.get(ref).id,"edit");
  quiz.ownerId="other";
  await assert.rejects(read(19),{code:"ROLE_REQUIRED"});
  assert.equal(messages.length,2);
});
test("explicit published reads persist source, never silently fall back after unpublish",async()=>{
  const {read,quiz,draft,records}=fixture();
  const path="quizzes/functions/revisions/pub";
  records.set(path,{...draft,state:"ready"});
  for(const n of [17,18])records.set(path+"/items/i"+n,{itemId:"i"+n,statementLatex:"Published "+n});
  assert.match((await read(17,{quizId:"functions",source:"published"})).reply,/Published 17/);
  assert.match((await read(18)).reply,/Published 18/);
  delete quiz.publishedRevisionId;
  await assert.rejects(read(19),{code:"PUBLISHED_UNAVAILABLE"});
  assert.match((await read(20,{source:"draft"})).reply,/Draft i20/);
});
test("linked work preserves import and batch history, rejects other owners and removed jobs",async()=>{
  const {records,run,ref}=fixture();
  const jobId="a".repeat(64);
  records.set("mimoBatchJobs/"+jobId,{uid,quizId:"functions",state:"ready",fileName:"math.pdf"});
  records.set("jobs/own",{requestedBy:uid,kind:"import",status:"running"});
  await run({action:"draft.link",importJobId:"own"});
  await run({action:"draft.link",quizId:"functions",jobId});
  await run({action:"draft.link",quizId:null});
  assert.equal(records.get(ref).id,undefined);
  const result=await run({action:"chat.related"});
  assert.deepEqual(result.imports,[{jobId:"own",status:"running"}]);
  assert.equal(result.documents[0].kind,"batch");
  records.get("jobs/own").requestedBy="other";
  records.get("mimoBatchJobs/"+jobId).removed=true;
  const hidden=await run({action:"chat.related"});
  assert.deepEqual(hidden.imports,[]);assert.deepEqual(hidden.documents,[]);
});

import {findDraft} from "../../js/services/chat-draft.js";
import {draftPlan} from "../src/mimo/draft-agent.js";
import {missingIndexes} from "../../scripts/release/check-indexes.mjs";
import {createHash} from "node:crypto";

test("title matching waits for disambiguation across pages, with a unique exact match preferred",async()=>{
  const list=async(_,q)=>q.cursor?{items:[{title:"Algebra B",id:"b"}]}:
    {items:[{title:"Algebra A",id:"a"}],nextCursor:"next"};
  const choose=rows=>{assert.deepEqual(rows.map(r=>r.id),["a","b"]);return null};
  assert.equal(await findDraft(list,"Algebra",null,choose),null);
  assert.equal((await findDraft(list,"Algebra B",null,noAI)).id,"b");
});

test("whole draft plans cover all 60 positions in three version-bound parts, no silent truncation",async()=>{
  const questions=Array.from({length:60},(_,i)=>({itemId:"q"+i,content:{statementLatex:"x=2"},grading:{acceptedAnswers:["2"]}}));
  const dispatch=async()=>({data:{quiz:{ownerId:uid},draft:{version:7,itemOrder:questions.map(q=>q.itemId)},questions}});
  const calls=[];
  const send=async({data})=>{
    const group=JSON.parse(data.context).questions.map(q=>q.number);calls.push(group);
    return {reply:JSON.stringify(group.map(number=>({op:"edit",number,points:2})))};
  };
  const plan=extra=>draftPlan({auth,dispatch,send,fail,data:{message:"Change points",quizId:"draft",requestId:rid(3),...extra}});
  assert.deepEqual(await plan({}),{version:7,parts:3});
  await assert.rejects(plan({version:6}),/DRAFT_CHANGED/);
  assert.equal(calls.length,0);
  for(let part=0;part<3;part++)assert.equal((await plan({part,version:7})).ops.length,20);
  assert.deepEqual(calls.flat(),Array.from({length:60},(_,i)=>i+1));
  questions.push({itemId:"extra"});
  await assert.rejects(plan({}),/DRAFT_SELECTION_LIMIT/);
  assert.equal(calls.length,3);
});

test("a stored PDF or PNG requires ownership, the original content type and matching digest",async()=>{
  const jobId="f".repeat(64);
  for(const [kind,contentType,bytes] of [["single","image/png",Buffer.from("89504e470d0a1a0a","hex")],
    ["batch","application/pdf",Buffer.from("%PDF-1.4\n%%EOF")]]){
    const row={uid:"other",contentType,artifactId:threadId,source:{source_artifact_id:threadId},digest:"0".repeat(64)};
    const path=(kind==="batch"?"mimoBatchJobs/":"mimoExtractionJobs/")+jobId;
    const db={doc:key=>({get:async()=>({exists:true,data:()=>key===path?row:key==="roles/"+uid?{role:"teacher"}:null})}),runTransaction:noAI};
    let fetches=0;
    const hub=createAiHub({db,projectKey:"offline_test_placeholder_123456789",fetchImpl:async()=>{
      fetches++;return new Response(bytes,{headers:{"Content-Type":contentType}});
    }});
    const read=()=>hub({auth,data:{action:"document.source",kind,jobId}});
    await assert.rejects(read(),{code:"JOB_NOT_FOUND"});assert.equal(fetches,0);
    row.uid=uid;
    await assert.rejects(read(),{code:"MIMO_INVALID_RESPONSE"});
    row.digest=createHash("sha256").update(bytes).digest("hex");
    assert.equal((await read()).base64,bytes.toString("base64"));
    row.removed=true;await assert.rejects(read(),{code:"JOB_NOT_FOUND"});assert.equal(fetches,2);
  }
});

test("an incomplete Firestore index blocks release even with matching key fields",()=>{
  const required={collectionGroup:"mimoChatJobs",queryScope:"COLLECTION",fields:[{fieldPath:"uid",order:"ASCENDING"}]};
  const live={name:"projects/example/databases/(default)/collectionGroups/mimoChatJobs/indexes/one",state:"CREATING",
    fields:[...required.fields,{fieldPath:"__name__",order:"ASCENDING"}]};
  assert.equal(missingIndexes([live],[required]).length,1);
  live.state="READY";assert.equal(missingIndexes([live],[required]).length,0);
  live.queryScope="COLLECTION_GROUP";assert.equal(missingIndexes([live],[required]).length,1);
});

test("a completed import can supply the first implicit read only for its owner",async()=>{
  const {run,read,records}=fixture();
  const job={requestedBy:uid,kind:"import",status:"running"};
  records.set("jobs/import1",job);
  await run({action:"draft.link",importJobId:"import1"});
  await assert.rejects(read(17),{code:"INVALID_FIELDS"});
  job.status="succeeded";job.result={quizId:"functions"};job.requestedBy="other";
  await assert.rejects(read(17),{code:"INVALID_FIELDS"});
  job.requestedBy=uid;
  assert.match((await read(17)).reply,/Draft i17/);
});

test("named question shortcuts bypass the router without swallowing edits or generation",async()=>{
  for(const [message,title,number] of [
    ["general functions problem 5","general functions",5],
    ["Functions – General Quiz · Q5","Functions – General",5],
    ["Algebra quizinin 3-cü sualını göstər","Algebra",3],
    ["Algebra quiz 5","Algebra",5],
    ["Algebra quizində sual 2","Algebra",2],
    ["Funksiyalar testinin 2-ci sualını tap","Funksiyalar",2],
  ])assert.deepEqual(await routeTurn(auth,{message,requestId:rid(number)},noAI,fail,noAI),{action:"read",title,number});
  const {localQuizRead}=await import("../src/mimo/route-turn.js");
  for(const input of ["Solve problem 5","Make Q29 harder","Algebra quiz 5-ci sualı dəyiş","Generate 5 questions","Algebra Q101","Algebra Q0"])
    assert.equal(localQuizRead(input),null,input);
});

test("unordered title words only apply to reads and ambiguous matches need a choice",async()=>{
  const {findDraft}=await import("../../js/services/chat-draft.js");
  const quizzes=[{id:"one",title:"Functions – General Quiz"}];
  const api=async()=>({items:quizzes});
  const lookup=choose=>findDraft(api,"general functions",null,choose,{readOnly:true});
  assert.equal((await lookup(noAI)).id,"one");
  await assert.rejects(()=>findDraft(api,"general functions",null,noAI),/No matching/);
  quizzes.push({id:"two",title:"Functions General Practice"});
  assert.equal(await lookup(rows=>rows.length),2);
});
