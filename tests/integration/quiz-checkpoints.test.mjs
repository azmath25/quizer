import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {initializeApp,deleteApp} from "../../functions/node_modules/firebase-admin/lib/esm/app/index.js";
import {getFirestore} from "../../functions/node_modules/firebase-admin/lib/esm/firestore/index.js";
import {quizCheckpoints} from "../../functions/src/mimo/quiz-checkpoints.js";

assert.match(process.env.FIRESTORE_EMULATOR_HOST||"",/^(?:localhost|127\.0\.0\.1):\d+$/);
const app=initializeApp({projectId:"demo-mathquiz-v2"},"checkpoints-"+randomUUID());
const db=getFirestore(app);
test.after(async()=>{await db.terminate();await deleteApp(app);});
const plan={request:"30 arithmetic questions",total:30,
  groups:[{topic:"addition",difficulty:"easy",type:"open",count:30}],
  budgetMicros:25000,runMicros:5000,maxCalls:5};
async function fixture(){
  const auth={uid:randomUUID(),token:{email_verified:true}};
  const tasks=db.collection("offlineQuizTasks_"+randomUUID()),taskId=randomUUID();
  const role=db.doc("roles/"+auth.uid);
  await role.set({role:"teacher"});
  const open=(account=auth,now=Date.now)=>quizCheckpoints({tasks,taskId,auth:account,now});
  return {open,role,tasks,auth};
}
const response=({call,requestId,context})=>({
  call,requestId,runId:randomUUID(),reply:"\\quiztitle{Sums}\n"+JSON.parse(context).slots.map(n=>
    "\\begin{problem}Compute $"+n+"+1$.\\answer{"+(n+1)+"}\\begin{solution}Add one.\\end{solution}\\end{problem}").join("\n"),
});

test("concurrent claim, reload after dispatch, duplicate completion, resume 24/30",async()=>{
  const {open,tasks}=await fixture();
  let state=await open().create(plan);
  await assert.rejects(open().create({...plan,request:"Different request"}),/REQUEST_ID_CONFLICT/);
  const requests=new Set();
  for(let i=0;i<5;i++){
    // Exercise contention once. Replaying later calls serially keeps emulator time low.
    const claim=()=>open().claim(state.version);
    const claims=i===0?await Promise.all([claim(),claim()]):[await claim(),await claim()];
    const winners=claims.filter(c=>c.work);
    assert.equal(winners.length,1);
    const {work}=winners[0];
    requests.add(work.requestId);
    const original=await open().pending();
    assert.equal(original.requestId,work.requestId);
    assert.equal(original.status,"reserved");
    assert.equal((await open().claim(winners[0].progress.version)).work,undefined);
    if(i===4)assert.deepEqual(JSON.parse(work.context).slots,[25,26,27,28,29,30]);
    const event=response(work);
    await open().bind(event);
    assert.equal((await open().pending()).runId,event.runId);
    await assert.rejects(open().complete({...event,runId:randomUUID()}),/INVALID_RECEIPT/);
    const complete=()=>open().complete(event);
    const [settled,replay]=i===0?await Promise.all([complete(),complete()]):[await complete(),await complete()];
    assert.deepEqual(replay,settled);
    await assert.rejects(open().complete({...event,reply:"different"}),/REQUEST_ID_CONFLICT/);
    assert.equal(settled.accepted,6*(i+1));
    state=await open().create(plan);
    assert.deepEqual(state,settled);
    if(i===3){
      await assert.rejects(open().review(state.version),/INCOMPLETE_TASK/);
      const reviewed=await open().review(state.version,{allowPartial:true});
      assert.equal(reviewed.ordered.length,24);
      assert.equal(reviewed.partial,true);
    }
  }
  assert.equal(requests.size,5);
  assert.equal(state.status,"review");
  assert.equal(state.reservedMicros,25000);
  assert.equal((await open().claim(state.version)).work,undefined);
  const reviewed=await open().review(state.version);
  assert.equal(reviewed.ordered.length,30);
  assert.equal(reviewed.requiresReview,true);
  assert.equal(reviewed.ordered[28].prompt,"Compute $29+1$.");
  const [manifest]=(await tasks.get()).docs;
  assert.equal((await manifest.ref.collection("receipts").get()).size,5);
  const records=await manifest.ref.collection("revisions").get();
  assert.equal(records.size,30);
  await records.docs[0].ref.update({"question.prompt":"Altered"});
  await assert.rejects(open().review(state.version),/REVISION_MISMATCH/);
});

test("authorization, stale cancellation and a late reply cannot alter accepted revisions",async()=>{
  const {open,role}=await fixture();
  await open().create(plan);
  const outsider={uid:randomUUID(),token:{email_verified:true}};
  await db.doc("roles/"+outsider.uid).set({role:"teacher"});
  await assert.rejects(open(outsider).inspect(),/TASK_NOT_FOUND/);
  await role.update({aiEnabled:false});
  await assert.rejects(open().claim(1),/ROLE_REQUIRED/);
  await role.update({aiEnabled:true});
  const claim=await open().claim(1);
  const event=response(claim.work);
  await assert.rejects(open().cancel(1),/TASK_CHANGED/);
  const stopped=await open().cancel(claim.progress.version);
  await open().bind(event);
  await assert.rejects(open().complete(event),/TASK_CHANGED/);
  assert.equal(stopped.status,"cancelled");
  assert.deepEqual(await open().inspect(),stopped);
  assert.equal((await open().claim(stopped.version)).work,undefined);
});

test("timeout holds the original charge until its exact receipt is recovered",async()=>{
  const {open,auth}=await fixture();
  let clock=1000;
  const store=open(auth,()=>clock);
  await store.create(plan);
  const {work}=await store.claim(1);
  clock+=149999;
  assert.equal((await store.checkReservation()).status,"running");
  clock++;
  const hold=await store.checkReservation();
  assert.equal(hold.status,"attention");
  assert.equal((await store.claim(hold.version)).work,undefined);
  assert.equal((await store.pending()).requestId,work.requestId);
  const event=response(work);
  await assert.rejects(store.bind({...event,requestId:"wrong"}),/INVALID_RECEIPT/);
  await store.bind(event);
  await assert.rejects(store.bind({...event,runId:randomUUID()}),/INVALID_RECEIPT/);
  const result=await store.complete(event);
  assert.equal(result.accepted,6);
  assert.equal(result.reservedMicros,5000);
  assert.equal(result.calls,1);
  assert.equal(await store.pending(),null);
});

import {createAiHub} from "../../functions/src/mimo/ai-hub.js";
import {chatJobs} from "../../functions/src/mimo/chat-jobs.js";
import {parseLatex} from "../../shared/latex-parser.js";

test("approved Auto task reloads from 24/30, resumes via scheduler and opens private review",async t=>{
  const {auth}=await fixture();
  for(const key of ["QUIZER_MIMO_NEXT","QUIZER_MIMO_QUIZ_BATCH","QUIZER_MIMO_TYPED_CHAT"]){
    const old=process.env[key];
    t.after(()=>{if(old===undefined)delete process.env[key];else process.env[key]=old;});
    process.env[key]=String(!key.endsWith("TYPED_CHAT"));
  }
  let clock=Date.UTC(2026,11,15,12),turn;
  const runs=new Map(),batches=[],requests=[];
  const memoryStore={
    async saveTurn(row){turn=row;return {threadId:row.threadId,saved:true};},
    async getThread(uid,threadId){
      assert.equal(uid,auth.uid);
      assert.equal(threadId,turn.threadId);
      return {thread:{id:threadId},messages:[{role:"assistant",requestId:turn.requestId,capability:turn.capability,content:turn.reply}]};
    },
  };
  const fetchImpl=async(url,opts)=>{
    requests.push(String(url));
    const json=data=>new Response(JSON.stringify(data),{headers:{"Content-Type":"application/json"}});
    if(opts.method==="POST"){
      const body=JSON.parse(opts.body),input=JSON.parse(body.input);
      const context=input.authorized_context,id=randomUUID();
      batches.push(JSON.parse(context).slots);
      runs.set(id,response({context}).reply);
      return json({id,status:"queued",version:body.version});
    }
    const id=String(url).split("/").pop();
    return json({id,status:"completed",version:1,output:{exports:{reply:runs.get(id)}}});
  };
  const opts={db,memoryStore,fetchImpl,projectKey:"server_only_emulator_1234567890",now:()=>clock};
  const send=(action,data)=>createAiHub(opts)({auth,data:{action,...data}});
  const message="Generate 30 questions on arithmetic",requestId=randomUUID();
  const {digest,minimum,maxCalls}=await send("quiz.plan",{message});
  assert.equal(minimum,5);
  assert.equal(maxCalls,7);
  await assert.rejects(send("quiz.start",{message,digest:"wrong",requestId}),/PLAN_CHANGED/);
  const start=()=>send("quiz.start",{message,digest,requestId});
  const first=await start();
  assert.equal((await start()).threadId,first.threadId);
  assert.deepEqual(requests,[]);
  const status=()=>send("chat.status",{requestId});
  for(let i=1;i<=4;i++){
    const state=await status();
    assert.equal(state.status,"running",JSON.stringify({state,requests}));
    assert.equal(batches.length,i);
  }
  const held=await status();
  assert.equal(held.progress.accepted,24);
  assert.equal((await status()).progress.accepted,24);
  assert.equal(batches.length,4);
  clock+=61000;
  await chatJobs({...opts,store:()=>memoryStore,account:async uid=>({uid,emailVerified:true}),fail:code=>{throw Error(code);}}).sweep();
  assert.deepEqual(batches[4],[25,26,27,28,29,30]);
  const done=await status();
  assert.equal(done.progress.accepted,30);
  assert.equal(done.status,"completed");
  assert.equal((await status()).status,"completed");
  assert.equal(batches.length,5);
  assert.equal(requests.length,10);
  assert.ok(requests[0].endsWith("/v1/workflows/qnext_quiz_generate/runs"));
  assert.ok(!turn.reply.includes("Compute"));
  const chat=await send("chat.get",{threadId:first.threadId});
  assert.equal(chat.messages[0].progress.accepted,30);
  const review={requestId,version:done.progress.version,allowPartial:false};
  await assert.rejects(send("quiz.review",{...review,version:1}),/JOB_NOT_READY/);
  const result=await send("quiz.review",review);
  assert.equal(parseLatex(result.source).quiz.questions.length,30);
  assert.equal(requests.length,10);
  const another=randomUUID();
  await send("quiz.start",{message,digest,requestId:another});
  assert.equal((await send("chat.cancel",{requestId:another})).status,"cancelled");
  assert.equal((await send("chat.status",{requestId:another})).status,"cancelled");
  assert.equal(requests.length,10);
});
