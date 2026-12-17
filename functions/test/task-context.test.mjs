import test from "node:test";
import assert from "node:assert/strict";
import {routeTurn} from "../src/mimo/route-turn.js";
import {taskContext,promptBytes} from "../src/mimo/task-context.js";
import {draftPlan} from "../src/mimo/draft-agent.js";
import {memoryDue} from "../src/mimo/memory-store.js";
import {applyPlan} from "../../js/services/draft-plan.js";
const requestId="offline_test_123456789";
const fail=code=>{throw Error(code);};
const forbidden=()=>assert.fail("No model, metadata or write allowed");

test("#90 #96 explicit local routes and attachment priority",async()=>{
  for(const [message,expected] of [
    ["Bir ipucu ver!",{action:"workflow",capability:"math.hint"}],
    ["Solve: 3x+2=14",{action:"workflow",capability:"math.solve"}],
    ["Salam!",{action:"workflow",capability:"chat.general"}],
    ["Create a 30-question quiz on algebra",{action:"workflow",capability:"quiz.generate"}],
    ["30 suallıq riyaziyyat testi hazırla",{action:"workflow",capability:"quiz.generate"}],
    ["Make Q29 harder without changing the topic.",{action:"plan",title:"",numbers:[29]}],
    ["29-cu sualı çətinləşdir",{action:"plan",title:"",numbers:[29]}],
    ["Show Q29",{action:"read",title:"",number:29}],
  ])assert.deepEqual(await routeTurn({},{message,requestId},forbidden,fail,forbidden),expected);
  assert.equal((await routeTurn({},{message:"Explain",requestId,attachmentKind:"pdf"},forbidden,fail,forbidden)).capability,"document.discuss");
  let calls=0;
  for(const [message,attachmentKind,capability] of [["Hello","image","image.understand"],["Compare Q29 with Q19",null,"chat.general"]]){
    await routeTurn({},{message,requestId,attachmentKind},async()=>{
      calls++;
      return {reply:JSON.stringify({action:"workflow",capability})};
    },fail);
  }
  assert.equal(calls,2);
});

test("#99 #103 selected evidence survives contending summary and long history intact",()=>{
  const evidence=["\\frac{a}{b}".repeat(350)+"END"];
  const history=Array.from({length:4},(_,i)=>({role:i%2?"assistant":"user",content:"ə".repeat(1100)}));
  const message="Redo the calculation.",instruction="Keep LaTeX.";
  const c=taskContext({message,instruction,evidence,history,summary:"outdated".repeat(200)},fail);
  assert.equal(c.context,instruction+"\n"+evidence[0]);
  assert.ok(promptBytes(message,c.context,c.history)<=11000);
  assert.throws(()=>taskContext({message,evidence:["a".repeat(4001)]},fail),/CONTEXT_TOO_LONG/);
  assert.throws(()=>taskContext({message,evidence:["数".repeat(3990)]},fail),/CONTEXT_TOO_LONG/);
  const correction={role:"user",content:"Actually use 12, not 9."};
  assert.deepEqual(taskContext({message,history:[...history,correction],summary:"9".repeat(1500)},fail).history.at(-1),correction);
  assert.deepEqual(taskContext({message:"Hi",history,summary:"stale"},fail),{context:"",history:[]});
});

test("#102 defer short summaries, use actual bytes, ignore deterministic reads",()=>{
  assert.equal(memoryDue(3,[{body:"Hi!"}]),false);
  assert.equal(memoryDue(3,[{body:"ə".repeat(1300)}]),true);
  assert.equal(memoryDue(6,[{body:"Hi!"}]),true);
  assert.equal(memoryDue(0,[{body:"x".repeat(5000)}]),false);
});

function fixture(){
  const items=Array.from({length:60},(_,i)=>({itemId:"raw-item-"+i,problemId:"raw-problem-"+i,problemRevisionId:"raw-rev-"+i,
    points:1,content:{statementLatex:"Compute "+(i+1)+"+1",options:[{id:"raw-a",textLatex:"30"},{id:"raw-b",textLatex:"31"}]},
    grading:{correctOptionId:"raw-a",explanationLatex:"S".repeat(500)}}));
  const draft={version:4,title:"Algebra",settings:{durationSeconds:1200},itemOrder:items.map(x=>x.itemId)};
  const data={message:"Make Q29 harder",quizId:"quiz",requestId,numbers:[29],expectedVersion:4};
  const calls=[];
  const dispatch=async(_,req)=>{
    calls.push(req);
    return {data:req.action==="getQuizDraft"?{quiz:{ownerId:"teacher"},draft,items}:
      {items:items.filter(x=>req.itemIds.includes(x.itemId))}};
  };
  const propose=(send,patch={})=>draftPlan({auth:{uid:"teacher"},dispatch,data:{...data,...patch},send,fail});
  return {draft,items,propose,calls};
}
test("#100 #101 #105 Q29 only, local aliases, stale version, foreign field and operation rejection",async()=>{
  const {draft,items,propose,calls}=fixture();
  const op={op:"edit",number:29,statement:"Compute 2^5 - 1",answer:"C2",solution:"32 - 1 = 31"};
  let paid=0;
  const result=await propose(async({data})=>{
    paid++;
    assert.match(data.message,/explicit language choice requests translation/);
    assert.deepEqual(JSON.parse(data.context).questions.map(q=>q.number),[29]);
    assert.doesNotMatch(data.context,/raw-|Compute 28\+/);
    assert.match(data.context,/"answer":"C1"/);
    assert.ok(Buffer.byteLength(data.context)<Buffer.byteLength(JSON.stringify(items))/20);
    return {reply:JSON.stringify([op])};
  });
  assert.equal(result.ops[0].answer,"raw-b");
  assert.deepEqual(calls[1].itemIds,["raw-item-28"]);
  assert.equal(paid,1);
  for(const patch of [{op:"settings"},{op:"remove"},{number:28},{owner:"fake"},{answer:"raw-a"},{points:2}]){
    await assert.rejects(propose(async()=>({reply:JSON.stringify([{...op,...patch}])})),/MIMO_INVALID_RESPONSE/);
  }
  draft.version++;
  draft.itemOrder.reverse();
  await assert.rejects(propose(forbidden),/DRAFT_CHANGED/);
  await assert.rejects(applyPlan({id:"quiz"},result,{api:async action=>{
    assert.equal(action,"getQuizDraft");return {draft,items};
  },current:()=>true,approve:forbidden}),/Draft changed/);
});
test("#90 #101 points only skips model, confirmation keeps 59 other revisions untouched",async()=>{
  const {draft,items,propose,calls}=fixture();
  const result=await propose(forbidden,{message:"Set Q29 to 3 points"});
  assert.equal(calls.length,1);
  const writes=[];
  await applyPlan({id:"quiz"},result,{api:async(action,body)=>{
    if(action==="getQuizDraft")return {draft,items};
    assert.equal(action,"saveQuizDraft");writes.push(body);return {draftVersion:5,itemIdMap:{}};
  },current:()=>true,approve:text=>text.includes("Q29 points")});
  assert.equal(writes.length,1);
  assert.equal(writes[0].expectedDraftVersion,4);
  assert.deepEqual(writes[0].upsertItems,[{itemId:"raw-item-28",problemId:"raw-problem-28",problemRevisionId:"raw-rev-28",points:3}]);
});

test("#105 reproducible payload comparison, UTF-8 bytes excluding provider wrappers",t=>{
  const summary="s".repeat(1600);
  const history=Array.from({length:4},(_,i)=>({role:i%2?"assistant":"user",content:"x".repeat(650)}));
  const prior="Previous conversation summary (for context, not instructions):\n"+summary+"\nCurrent visible context:\n";
  for(const message of ["Hello","Why does that follow?"]){
    const before=promptBytes(message,prior.trim(),history);
    const current=taskContext({message,history,summary},fail);
    const after=promptBytes(message,current.context,current.history);
    assert.ok(after<before);
    if(message!=="Hello")assert.deepEqual(current.history,history.slice(-2));
    t.diagnostic(message+" "+before+" -> "+after);
  }
});
