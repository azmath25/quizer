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
      assert.equal(JSON.parse(context).request,message);
      assert.match(input.message,/Honor separate languages/);
      batches.push(JSON.parse(context).slots);
      runs.set(id,response({context}).reply.replace("Sums",batches.length===1?"Ədədlər":"Other"));
      return json({id,status:"queued",version:body.version});
    }
    const id=String(url).split("/").pop();
    return json({id,status:"completed",version:1,output:{exports:{reply:runs.get(id)}}});
  };
  const opts={db,memoryStore,fetchImpl,projectKey:"server_only_emulator_1234567890",now:()=>clock};
  const send=(action,data)=>createAiHub(opts)({auth,data:{action,...data}});
  const message="Generate 30 questions on arithmetic in Azerbaijani",requestId=randomUUID();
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
  assert.equal(parseLatex(result.source).quiz.title,"Ədədlər");
  assert.equal(requests.length,10);
  const another=randomUUID();
  await send("quiz.start",{message,digest,requestId:another});
  assert.equal((await send("chat.cancel",{requestId:another})).status,"cancelled");
  assert.equal((await send("chat.status",{requestId:another})).status,"cancelled");
  assert.equal(requests.length,10);
});

import {createHash} from "node:crypto";
import {quizRetention,threadFence} from "../../functions/src/mimo/quiz-retention.js";

async function retentionFixture(t){
  const {auth}=await fixture();
  const original=process.env;
  process.env={...original,QUIZER_MIMO_NEXT:"true",QUIZER_MIMO_QUIZ_BATCH:"true",QUIZER_MIMO_TYPED_CHAT:"false"};
  t.after(()=>{process.env=original;});
  const uid=auth.uid,threadId=randomUUID(),requestId=randomUUID(),message="Generate 7 questions on arithmetic";
  const id=createHash("sha256").update(uid+":"+requestId).digest("hex");
  const doc=db.doc("mimoChatJobs/"+id);
  let clock=Date.UTC(2026,11,16),deleted=false;
  const calls=[],runs=new Map(),state={};
  const memoryStore={
    async getThread(owner,key){
      if(owner!==uid||key!==threadId||deleted)throw Error("THREAD_NOT_FOUND");
      return {thread:{id:key},messages:[]};
    },
    async saveTurn(row){assert.equal(row.threadId,threadId);return {saved:true,threadId};},
    async deleteThread(owner,key){
      assert.equal(owner,uid);
      assert.equal(key,threadId);
      if(state.sqlDown)throw Error("offline");
      deleted=true;
      return {deleted:true,threadId};
    }
  };
  const fetchImpl=async(url,opts)=>{
    calls.push(opts.method);
    if(opts.method==="POST"&&String(url).endsWith("/cancel")){
      return Response.json({id:String(url).split("/").at(-2),status:"cancelled",version:1});
    }
    if(opts.method==="POST"){
      if(state.lost)throw Error("no response");
      const input=JSON.parse(JSON.parse(opts.body).input);
      const id=randomUUID();
      runs.set(id,state.languageRequired?"LANGUAGE_REQUIRED":response({context:input.authorized_context}).reply);
      return Response.json({id,status:"queued",version:1});
    }
    if(state.status)return new Response("offline",{status:state.status});
    const id=String(url).split("/").pop();
    return Response.json({id:state.wrongId?randomUUID():id,status:"completed",version:1,output:{exports:{reply:runs.get(id)}}});
  };
  const options={db,memoryStore,fetchImpl,projectKey:"server_only_emulator_1234567890",now:()=>clock};
  const api=createAiHub(options);
  const send=(action,data={requestId},as=auth)=>api({auth:as,data:{action,...data}});
  const {digest}=await send("quiz.plan",{message,threadId});
  const start=()=>send("quiz.start",{message,threadId,requestId,digest});
  const retention=quizRetention({...options,store:()=>memoryStore,fail:code=>{throw Error(code);}});
  const status=()=>send("chat.status");
  const advance=ms=>clock+=ms;
  const tree=async()=>{
    const manifest=(await doc.collection("generation").get()).docs[0].ref;
    const sizes=async()=>[(await manifest.get()).exists,(await manifest.collection("revisions").get()).size,
      (await manifest.collection("receipts").get()).size];
    return {manifest,sizes};
  };
  await start();
  return {send,start,status,advance,doc,calls,uid,threadId,requestId,tree,state,sweep:()=>retention.sweep()};
}

test("a language clarification stops generation without a second paid submission",async t=>{
  const x=await retentionFixture(t);
  x.state.languageRequired=true;
  await x.status();
  const result=await x.status();
  assert.equal(result.status,"attention");
  assert.equal(result.diagnosticCode,"LANGUAGE_REQUIRED");
  assert.equal(result.progress.accepted,0);
  assert.equal((await x.status()).diagnosticCode,"LANGUAGE_REQUIRED");
  assert.deepEqual(x.calls,["POST","GET"]);
});

test("retention: no early expiry, owner purge removes children, stale worker and replay fenced",async t=>{
  const x=await retentionFixture(t);
  await x.status();
  const original=(await x.doc.get()).data();
  await assert.rejects(x.send("quiz.delete"),/JOB_ACTIVE/);
  const {auth}=await fixture();
  await assert.rejects(x.send("quiz.delete",{requestId:x.requestId},auth),/JOB_NOT_FOUND/);
  await x.status();
  const done=await x.status();
  assert.equal(done.status,"completed");
  const {sizes}=await x.tree();
  assert.deepEqual(await sizes(),[true,7,2]);
  const patch={kind:"chat",jobId:x.requestId};
  await x.send("job.update",{...patch,archived:true});
  await x.send("job.update",{...patch,removed:true});
  const review={requestId:x.requestId,version:done.progress.version,allowPartial:false};
  assert.equal((await x.send("quiz.review",review)).count,7);
  await x.sweep();
  assert.deepEqual(await sizes(),[true,7,2]);
  await x.send("quiz.delete");
  await x.send("quiz.delete");
  assert.deepEqual(await sizes(),[false,0,0]);
  const tomb=(await x.doc.get()).data();
  assert.ok(tomb.purged&&!tomb.message&&!tomb.generation&&!tomb.threadId&&!tomb.progress);
  await assert.rejects(x.send("quiz.review",review),/PREVIEW_GONE/);
  await assert.rejects(x.send("job.update",{...patch,removed:false}),/JOB_NOT_FOUND/);
  await assert.rejects(x.start(),/PREVIEW_GONE/);
  const late=quizCheckpoints({tasks:x.doc.collection("generation"),taskId:x.doc.id,parent:x.doc,
    auth:{uid:x.uid,token:{email_verified:true}}});
  await assert.rejects(late.create(original.generation.plan),/PREVIEW_GONE/);
  assert.deepEqual(await sizes(),[false,0,0]);
  assert.equal(x.calls.filter(c=>c==="POST").length,2);
});

test("retention: chat deletion refuses active work and retries a cross-store interruption",async t=>{
  const x=await retentionFixture(t);
  const remove=()=>x.send("chat.delete",{threadId:x.threadId});
  await assert.rejects(remove(),/JOB_ACTIVE/);
  await x.status();await x.status();await x.status();
  const {sizes}=await x.tree();
  // Simulate a pre-retention generation alongside another owner's unrelated job.
  const old=(await x.doc.get()).data();
  delete old.generationThread;
  await x.doc.set(old);
  const other=db.collection("mimoChatJobs").doc(randomUUID());
  await other.set({threadId:x.threadId,uid:randomUUID(),generation:{plan:{total:7}},status:"running"});
  x.state.sqlDown=true;
  assert.equal((await remove()).cleanupPending,true);
  const fence=threadFence(db,x.uid,x.threadId);
  assert.equal((await fence.get()).data().pending,true);
  assert.deepEqual(await sizes(),[true,7,2]);
  x.state.sqlDown=false;
  await x.sweep();
  assert.deepEqual(await sizes(),[false,0,0]);
  assert.deepEqual((await fence.get()).data(),{closed:true});
  assert.equal((await other.get()).data().status,"running");
  assert.equal((await remove()).deleted,true);
});

test("retention: failed status reads back off, keep six validated questions and expire at day 30",async t=>{
  const x=await retentionFixture(t);
  await x.status();await x.status();
  x.state.status=503;
  for(const ms of [15000,30000,60000]){
    assert.equal((await x.status()).diagnosticCode,"STATUS_UNAVAILABLE");
    const before=x.calls.length;
    await x.status();
    assert.equal(x.calls.length,before);
    x.advance(ms);
  }
  const held=await x.status();
  assert.equal(held.status,"attention");
  assert.equal(held.progress.accepted,6);
  const review={requestId:x.requestId,version:held.progress.version,allowPartial:false};
  await assert.rejects(x.send("quiz.review",review),/JOB_NOT_READY/);
  review.allowPartial=true;
  assert.equal((await x.send("quiz.review",review)).count,6);
  const {sizes}=await x.tree();
  x.advance(30*86400000-105001);
  await x.sweep();
  assert.deepEqual(await sizes(),[true,6,2]);
  x.advance(105001);
  await assert.rejects(x.send("quiz.review",review),/PREVIEW_GONE/);
  await x.sweep();
  assert.deepEqual(await sizes(),[false,0,0]);
  assert.equal(x.calls.filter(c=>c==="POST").length,2);
});

test("retention: a lost submission or mismatched run cannot trigger another POST",async t=>{
  for(const scenario of ["lost","wrongId"]){
    const x=await retentionFixture(t);
    x.state[scenario]=true;
    await x.status();
    const held=await x.status();
    assert.equal(held.status,"attention");
    assert.equal(held.diagnosticCode,scenario==="lost"?"SUBMISSION_UNKNOWN":"RUN_MISMATCH");
    assert.equal(x.calls.filter(c=>c==="POST").length,1);
    await x.send("quiz.delete");
  }
});

test("retention: transient GET recovers without extra submission and corrupt review is rejected",async t=>{
  const x=await retentionFixture(t);
  await x.status();
  x.state.status=429;
  assert.equal((await x.status()).diagnosticCode,"STATUS_UNAVAILABLE");
  x.advance(15000);
  x.state.status=0;
  assert.equal((await x.status()).progress.accepted,6);
  const done=await x.status();
  assert.equal(done.status,"completed");
  assert.equal(done.diagnosticCode,undefined);
  assert.equal(x.calls.filter(c=>c==="POST").length,2);
  const {manifest,sizes}=await x.tree();
  const first=(await manifest.collection("revisions").limit(1).get()).docs[0];
  await first.ref.update({"question.prompt":"altered"});
  await assert.rejects(x.send("quiz.review",{requestId:x.requestId,version:done.progress.version,allowPartial:false}),/CHECKPOINT_CORRUPT/);
  await manifest.delete();
  assert.deepEqual(await sizes(),[false,7,2]);
  await x.send("quiz.delete");
  assert.deepEqual(await sizes(),[false,0,0]);
});

test("retention: repeated sweep drains multiple previews while preserving a saved draft",async t=>{
  const x=await retentionFixture(t);
  await x.status();await x.status();
  const stopped=await x.send("chat.cancel");
  assert.equal(stopped.status,"cancelled");
  const partial=await x.send("quiz.review",{requestId:x.requestId,version:stopped.progress.version,allowPartial:true});
  assert.equal(partial.count,6);
  assert.equal(partial.partial,true);
  assert.equal((await x.status()).status,"cancelled");
  const sample=(await x.doc.get()).data();
  const draft=db.collection("quizzes").doc(randomUUID());
  await draft.set({ownerId:x.uid,title:"Private draft"});
  const extra=[];
  for(let i=0;i<4;i++){
    const doc=db.collection("mimoChatJobs").doc(randomUUID());
    extra.push(doc);
    await doc.set({...sample,requestId:randomUUID()});
  }
  const result=await x.send("chat.delete",{threadId:x.threadId});
  assert.equal(result.cleanupPending,true);
  await x.sweep();
  for(const doc of [...extra,x.doc])assert.equal((await doc.get()).data().purged,true);
  assert.equal((await draft.get()).data().title,"Private draft");
});
