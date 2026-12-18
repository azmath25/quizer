import {MAX_REPLY_CHARS} from "./reply-limit.js";
import {createHash,randomUUID} from "node:crypto";
import {quizRetention,threadFence,terminalQuiz,expiredQuiz} from "./quiz-retention.js";
import {createMimoClient} from "./client.js";
import {MIMO_CHAT_CONFIG} from "./teacher-chat.js";
import {quizRunner,generationReceipt} from "./quiz-runner.js";
import {typedResult} from "./capabilities.js";

const hash=v=>createHash("sha256").update(v).digest("hex");
export function chatJobs({db,store,projectKey,fetchImpl,fail,now=Date.now,account}){
  const retention=quizRetention({db,store,now,fail});
  const generation=quizRunner({db,store,projectKey,fetchImpl,fail,now,account});
  const ref=(uid,id)=>db.doc("mimoChatJobs/"+hash(uid+":"+id));
  const client=row=>createMimoClient({useTypedChat:row.transport==="typed-v2",...MIMO_CHAT_CONFIG,...(row.policy?{workflowId:row.policy.workflowId,version:row.policy.version,costLimitUsd:row.policy.costLimitUsd}:{}),projectKey,fetchImpl,timeoutMs:15000});
  const receipt=row=>row.generation?generationReceipt(row):({requestId:row.requestId,status:row.status,threadId:row.threadId,runId:row.runId||null,...(row.diagnosticCode==="MIMO_INVALID_RESPONSE"?{diagnosticCode:row.diagnosticCode}:{})});
  async function start(turn,send,source={}){
    const doc=ref(turn.uid,turn.requestId),digest=hash(JSON.stringify([turn,source]));
    const row={...turn,threadId:turn.threadId||randomUUID(),digest,status:"starting",createdAt:now(),nextAt:now()+150000};
    if(turn.generation){
      row.generationThread=threadFence(db,turn.uid,row.threadId).id;
      row.status="running";
      row.nextAt=now();
    }
    // One active typed generation per account across tabs. The guard points
    // at the durable job rather than a browser timeout or an arbitrary lease.
    // Completed/cancelled jobs do not block subsequent submissions.
    const guard=db.doc("mimoChatGuards/"+turn.uid);
    const existing=await db.runTransaction(async tx=>{
      const snap=await tx.get(doc);
      if(snap.exists){
        if(snap.data().purged||expiredQuiz(snap.data(),now()))fail("PREVIEW_GONE");
        if(snap.data().digest!==digest)fail("REQUEST_ID_CONFLICT");
        return snap.data();
      }
      if(turn.generation&&(await tx.get(threadFence(db,turn.uid,row.threadId))).exists)fail("THREAD_NOT_FOUND");
      const previous=(await tx.get(guard)).data();
      if(previous?.syncUntil>now())fail("CHAT_BUSY");
      if(typeof previous?.requestId==="string"&&previous.requestId!==turn.requestId){
        const other=(await tx.get(ref(turn.uid,previous.requestId))).data();
        if(other?.uid===turn.uid&&["starting","running"].includes(other.status))fail("CHAT_BUSY");
      }
      tx.create(doc,row);
      tx.set(guard,{requestId:turn.requestId,updatedAt:now()});
      return null;
    });
    if(existing)return receipt(existing);
    if(row.generation)return receipt(row);
    try{
      const {runId,transport,policy}=await send();
      await doc.update({runId,...(policy?{policy}:{}),...(transport?{transport}:{}),status:"running",nextAt:now()+10000});
      return receipt({...row,runId,status:"running"});
    }catch(error){
      await doc.update({status:["INVALID_FIELDS","RATE_LIMITED","ROLE_REQUIRED"].includes(error.code)?"failed":"attention",message:null,nextAt:null});
      throw error;
    }
  }
  async function read(uid,requestId,stop=false,auth=null){
    const doc=ref(uid,requestId),row=(await doc.get()).data();
    if(!row||row.uid!==uid||row.requestId!==requestId)fail("JOB_NOT_FOUND");
    if(row.purged||expiredQuiz(row,now()))fail("PREVIEW_GONE");
    if(row.generation)return generation.step(doc,row,auth,stop);
    if(row.status==="starting"&&row.nextAt<=now()){
      await db.runTransaction(async tx=>{
        if((await tx.get(doc)).data()?.status==="starting")tx.update(doc,{status:"attention",nextAt:null,message:null});
      });
      return receipt((await doc.get()).data());
    }
    if(row.status==="completed"){
      const saved=await store().getThread(uid,row.threadId);
      const reply=saved.messages?.find(m=>m.role==="assistant"&&m.requestId===row.requestId)?.content;
      const message=saved.messages?.find(m=>m.role==="user"&&m.requestId===row.requestId)?.content;
      return {...receipt(row),saved:true,...(reply?{reply,result:typedResult({runId:row.runId,reply,message},row.capability)}:{})};
    }
    if(!["running","waiting_for_review"].includes(row.status))return receipt(row);
    let run;
    try{
      run=await (stop?client(row).cancelRun({runId:row.runId}):client(row).getRun({runId:row.runId}));
    }catch(error){
      // A finished typed job returns 409 if cancellation lost the race.
      if(stop&&row.transport==="typed-v2"&&error.code==="MIMO_CONFLICT")return read(uid,requestId);
      if(error.code==="MIMO_INVALID_RESPONSE"){
        return db.runTransaction(async tx=>{
          const live=(await tx.get(doc)).data();
          if(!live||live.runId!==row.runId||!["running","waiting_for_review"].includes(live.status))return live?receipt(live):receipt(row);
          tx.update(doc,{status:"attention",nextAt:null,message:null,diagnosticCode:"MIMO_INVALID_RESPONSE"});
          return {...receipt({...live,status:"attention"}),diagnosticCode:"MIMO_INVALID_RESPONSE"};
        });
      }
      throw error;
    }
    if(run.runId!==row.runId)fail("MIMO_INVALID_RESPONSE");
    if(run.status==="completed"&&stop)return read(uid,requestId);
    const reply=run.output?.exports?.reply;
    const status=run.status==="completed"?(typeof reply==="string"&&reply.trim()&&reply.length<=MAX_REPLY_CHARS?"completed":"attention"):
      ["cancelled","failed","attention","waiting_for_review"].includes(run.status)?run.status:"running";
    if(["running","waiting_for_review"].includes(status)){
      if(row.status===status)return receipt(row);
      // A late polling response must never reopen a settled or revoked job.
      return db.runTransaction(async tx=>{
        const live=(await tx.get(doc)).data();
        if(live.status!==row.status||live.runId!==row.runId)return receipt(live);
        tx.update(doc,{status,nextAt:now()+60000,...(status==="running"?{resumedAt:now()}:{reviewAt:now()})});
        return receipt({...live,status});
      });
    }
    if(status==="completed")await store().saveTurn({...row,reply});
    await db.runTransaction(async tx=>{const live=(await tx.get(doc)).data();if(live?.runId===row.runId&&["running","waiting_for_review"].includes(live.status))tx.update(doc,{status,nextAt:null,message:null,imageJobId:null,imageAssetId:null});});
    return {...receipt({...row,status}),...(status==="completed"?{reply,saved:true,result:typedResult({runId:row.runId,reply,message:row.message},row.capability)}:{})};
  }
  async function sweep(){
    await retention.sweep().catch(()=>console.warn("quiz_cleanup_deferred"));
    const due=await db.collection("mimoChatJobs").where("nextAt",">",0).where("nextAt","<=",now()).limit(10).get();
    await Promise.all(due.docs.map(async doc=>{
      const row=doc.data();
      try{
        const role=(await db.doc("roles/"+row.uid).get()).data();
        if(role?.aiEnabled===false||!["teacher","admin"].includes(role?.role)||(role.accountStatus??"active")!=="active"){
          await db.runTransaction(async tx=>{
            const live=(await tx.get(doc.ref)).data();
            if(["starting","running","waiting_for_review"].includes(live?.status))
              tx.update(doc.ref,{status:"blocked",message:null,nextAt:null,...(live.generation?terminalQuiz(live,now()):{})});
          });return;
        }
        await read(row.uid,row.requestId);
      }catch{ /* Rotate transient failures. Reserved quiz calls cannot be submitted twice. */ }
      await db.runTransaction(async tx=>{
        const current=(await tx.get(doc.ref)).data();
        if(["running","waiting_for_review"].includes(current?.status)){
          const reviewing=current.status==="waiting_for_review";
          const since=reviewing?current.reviewAt:current.resumedAt;
          const expired=now()-(since??current.createdAt)>(reviewing?7:1)*86400000;
          tx.update(doc.ref,expired?{status:"attention",message:null,nextAt:null,...(current.generation?{...terminalQuiz(current,now()),diagnosticCode:"QUIZ_TIMEOUT"}:{})}:{nextAt:now()+(reviewing?300000:60000)});
        }
      });
    }));
  }
  async function quizSourcesFor(uid,threadId,requestId){
    const previous=(await ref(uid,requestId).get()).data();
    if(previous?.uid===uid&&previous.threadId===threadId&&previous.capability==="quiz.generate")return previous.quizSources;
  }
  return {start,read,sweep,quizSourcesFor,deleteThread:retention.deleteThread,
    deletePreview:(uid,id)=>retention.purge(ref(uid,id),uid),review:(auth,id,version,partial)=>generation.review(ref(auth.uid,id),auth,version,partial)};
}
