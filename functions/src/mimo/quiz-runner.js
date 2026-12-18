import {MAX_REPLY_CHARS} from "./reply-limit.js";
// One scheduler tick may submit at most one previously unclaimed batch.
// Never call Mimo inside a Firestore transaction or retry an ambiguous POST.
import {terminalQuiz,expiredQuiz} from "./quiz-retention.js";
import {quizCheckpoints} from "./quiz-checkpoints.js";
import {generationEnabled,generationPlan,reviewTex} from "./quiz-generation.js";
import {createTeacherChat,MIMO_CHAT_CONFIG,MAX_PER_DAY,MAX_PER_MINUTE} from "./teacher-chat.js";
import {createMimoClient} from "./client.js";

const active=status=>["running","waiting_for_review"].includes(status);
const readyToReview=status=>["review","budget_exhausted","retry_limit","no_progress"].includes(status);
function summary(p){
  return "Quiz review · "+p.accepted+" / "+p.total+" questions prepared. "+
    (p.quotaMet?"Check the mathematics and difficulty before import.":"Partial result ("+p.status.replaceAll("_"," ")+"). Review the missing questions before import.");
}
export function generationReceipt(row){
  return {requestId:row.requestId,threadId:row.threadId,status:row.status,progress:row.progress,
    ...(row.expiresAt?{expiresAt:row.expiresAt}:{}),...(row.diagnosticCode?{diagnosticCode:row.diagnosticCode}:{}),
    ...(row.status==="completed"?{reply:summary(row.progress),saved:true}:{})};
}

export function quizRunner({db,store,projectKey,fetchImpl,now,account,fail}){
  const checkpoints=(doc,auth)=>quizCheckpoints({tasks:doc.collection("generation"),auth,taskId:doc.id,now,parent:doc});
  const remote=row=>createMimoClient({...MIMO_CHAT_CONFIG,...row.policy,useTypedChat:row.transport==="typed-v2",
    projectKey,fetchImpl,timeoutMs:15000});
  async function review(doc,auth,version,allowPartial){
    const row=(await doc.get()).data();
    if(row?.uid!==auth.uid)fail("JOB_NOT_READY");
    if(row.purged||expiredQuiz(row,now()))fail("PREVIEW_GONE");
    const interrupted=["attention","cancelled"].includes(row.status);
    if(!row.generation||row.status!=="completed"&&!interrupted||!row.progress?.accepted||
       row.progress.version!==version||(!row.progress.quotaMet||interrupted)&&!allowPartial)fail("JOB_NOT_READY");
    const linked=!interrupted||row.generation.linked;
    if(linked)await store().getThread(row.uid,row.threadId,null,true);
    try{
      const result=await checkpoints(doc,auth).review(version,{allowPartial,interrupted});
      if(result.ordered.length!==row.progress.accepted)fail("CHECKPOINT_CORRUPT");
      let source;
      try{source=reviewTex(result.ordered,result.title);}catch{fail("CHECKPOINT_CORRUPT");}
      return {source,count:result.ordered.length,threadId:linked?row.threadId:null,partial:result.partial};
    }catch(error){
      if(["TASK_NOT_FOUND","REVISION_MISMATCH","INVALID_RECEIPT"].includes(error.message))fail("CHECKPOINT_CORRUPT");
      if(["PREVIEW_GONE","ROLE_REQUIRED","TASK_CHANGED"].includes(error.message))fail(error.message);
      throw error;
    }
  }
  async function step(doc,row,auth,stop){
    if(!active(row.status))return generationReceipt(row);
    const {uid,requestId,threadId}=row;
    if(!auth){
      const user=await account(uid);
      if(user?.uid!==uid||user.disabled||!user.emailVerified)fail("ROLE_REQUIRED");
      auth={uid:user.uid,token:{email_verified:user.emailVerified}};
    }
    if(auth.uid!==uid||auth.token?.email_verified!==true)fail("ROLE_REQUIRED");
    if(!stop&&row.retryAt>now())return generationReceipt(row);
    if(!stop&&row.waitUntil>now()&&row.progress?.status==="ready")return generationReceipt(row);
    const tasks=checkpoints(doc,auth);
    let p=await tasks.create(row.generation.plan);
    const update=async(status,delay=10000,diagnosticCode=null,retry=false)=>{
      const snapshot=await db.runTransaction(async tx=>{
        const live=(await tx.get(doc)).data();
        if(!active(live.status)||(live.progress?.version||0)>p.version)return live;
        if(retry&&live.retryAt>now())return live;
        const failures=retry?(live.readFailures||0)+1:0;
        const target=failures>=4?"attention":status;
        const patch={progress:p,status:target,nextAt:active(target)?now()+delay:null,diagnosticCode,
          readFailures:failures,retryAt:retry&&active(target)?now()+delay:null};
        if(target==="waiting_for_review"&&!live.reviewAt)patch.reviewAt=now();
        if(!active(target)){
          Object.assign(patch,terminalQuiz(live,now()));
        }
        tx.update(doc,patch);
        return {...live,...patch};
      });
      return generationReceipt(snapshot);
    };
    if(stop&&["ready","running","attention"].includes(p.status)){
      p=await tasks.cancel(p.version);
      const pending=await tasks.pending();
      if(pending?.runId){
        try{await remote(row).cancelRun({runId:pending.runId});}
        catch{return update("attention",0,"CANCEL_UNCONFIRMED");}
      }
      return update("cancelled");
    }
    if(p.status==="running"){
      const item=await tasks.pending();
      if(!item?.runId){
        p=await tasks.checkReservation();
        return p.status==="attention"?update("attention",0,"SUBMISSION_UNKNOWN"):update("running");
      }
      let run;
      try{run=await remote(row).getRun({runId:item.runId});}
      catch(error){
        // Only GET on the same bound run can be retried. Never issue a
        // second POST to compensate for a timeout or a malformed response.
        if(["MIMO_OUTCOME_UNKNOWN","MIMO_RATE_LIMITED","MIMO_UPSTREAM_UNAVAILABLE"].includes(error.code))
          return update("running",15000*2**(row.readFailures||0),"STATUS_UNAVAILABLE",true);
        return update("attention",0,error.code==="MIMO_INVALID_RESPONSE"?"MIMO_INVALID_RESPONSE":"STATUS_REJECTED");
      }
      if(run.runId!==item.runId||run.version!=null&&run.version!==row.policy.version)return update("attention",0,"RUN_MISMATCH");
      if(["queued","accepted","pending","running","processing"].includes(run.status))return update("running");
      if(run.status==="waiting_for_review")return update("waiting_for_review",60000);
      if(run.status!=="completed"||typeof run.output?.exports?.reply!=="string"||run.output.exports.reply.length>MAX_REPLY_CHARS)
        return update("attention",0,run.status==="completed"?"MIMO_INVALID_RESPONSE":"RUN_FAILED");
      p=await tasks.complete({...item,reply:run.output.exports.reply,usageRunId:run.usageRunId});
    }
    if(p.status==="language_required")return update("attention",0,"LANGUAGE_REQUIRED");
    if(readyToReview(p.status)){
      if(!p.accepted)return update("attention",0,"NO_VALID_QUESTIONS");
      // The owner sees a short receipt. Revisions stay outside the transcript.
      await store().saveTurn({uid,threadId,requestId,message:row.message,capability:"quiz.generate",reply:summary(p)});
      return update("completed");
    }
    if(p.status!=="ready")return update(p.status==="cancelled"?"cancelled":"attention");
    if(!generationEnabled())return update("attention",0,"PLAN_CHANGED");
    const fresh=generationPlan({uid,threadId:row.generation.originalThread,message:row.message},fail);
    if(fresh.preview.digest!==row.generation.digest)return update("attention",0,"PLAN_CHANGED");
    if(row.generation.originalThread){
      const thread=await store().getThread(uid,threadId,null,true);
      if(thread.thread?.archived)return update("attention",0,"THREAD_ARCHIVED");
    }
    // Defer known local quota waits before reserving. TeacherChat still
    // enforces the authoritative rolling and daily limits atomically.
    const limits=(await db.doc("mimoTeacherChatLimits/"+uid).get()).data();
    const current=now();
    if(limits?.day===new Date(current).toISOString().slice(0,10)){
      if(limits.count>=MAX_PER_DAY)return update("attention",0,"DAILY_LIMIT");
      const recent=(limits.recent||[]).filter(t=>t<=current&&current-t<60000);
      if(recent.length>=MAX_PER_MINUTE){
        const waitUntil=Math.min(...recent)+60050;
        await doc.update({waitUntil});
        return update("running",waitUntil-current);
      }
    }
    const claim=await tasks.claim(p.version);
    p=claim.progress;
    if(!claim.work)return update("running");
    const {work}=claim;
    const send=createTeacherChat({db,projectKey,fetchImpl,now});
    let submitted;
    try{
      submitted=await send({auth,data:{requestId:work.requestId,message:work.message,context:work.context}},
        {...MIMO_CHAT_CONFIG,id:"quiz.generate",execution:"background",costLimitUsd:work.maxMicros/1e6,
          parent:doc,parentRequest:requestId});
    }catch(error){
      return update("attention",0,error.code==="RATE_LIMITED"?"QUOTA_REJECTED":"SUBMISSION_UNKNOWN");
    }
    try{p=await tasks.bind({...work,runId:submitted.runId});}
    catch(error){
      if(!["TASK_CHANGED","PREVIEW_GONE"].includes(error.message))throw error;
      await remote(row).cancelRun({runId:submitted.runId}).catch(()=>{});
      const latest=(await doc.get()).data();
      if(latest?.purged)fail("PREVIEW_GONE");
      return generationReceipt(latest);
    }
    if(p.status==="cancelled"){
      await remote(row).cancelRun({runId:submitted.runId}).catch(()=>{});
      return update("cancelled");
    }
    return update("running");
  }
  return {step,review};
}
