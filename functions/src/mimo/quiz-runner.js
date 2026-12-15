// One scheduler tick may submit at most one previously unclaimed batch.
// Never call Mimo inside a Firestore transaction or retry an ambiguous POST.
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
    ...(row.status==="completed"?{reply:summary(row.progress),saved:true}:{})};
}

export function quizRunner({db,store,projectKey,fetchImpl,now,account,fail}){
  const checkpoints=(doc,auth)=>quizCheckpoints({tasks:doc.collection("generation"),auth,taskId:doc.id,now});
  const remote=row=>createMimoClient({...MIMO_CHAT_CONFIG,...row.policy,useTypedChat:row.transport==="typed-v2",
    projectKey,fetchImpl,timeoutMs:15000});
  async function review(doc,auth,version,allowPartial){
    const row=(await doc.get()).data();
    if(!row?.generation||row.uid!==auth.uid||row.status!=="completed"||row.removed||
      row.progress.version!==version||!row.progress.quotaMet&&!allowPartial)fail("JOB_NOT_READY");
    await store().getThread(row.uid,row.threadId,null,true);
    const result=await checkpoints(doc,auth).review(version,{allowPartial});
    return {source:reviewTex(result.ordered),count:result.ordered.length,threadId:row.threadId,partial:result.partial};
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
    if(!stop&&row.waitUntil>now()&&row.progress?.status==="ready")return generationReceipt(row);
    const tasks=checkpoints(doc,auth);
    let p=await tasks.create(row.generation.plan);
    const update=async(status,delay=10000)=>{
      const snapshot=await db.runTransaction(async tx=>{
        const live=(await tx.get(doc)).data();
        if(!active(live.status)||(live.progress?.version||0)>p.version)return live;
        const patch={progress:p,status,nextAt:active(status)?now()+delay:null};
        if(status==="waiting_for_review"&&!live.reviewAt)patch.reviewAt=now();
        if(!active(status)){
          patch.message=null;
          // Keep the budget for Jobs, drop the duplicate raw prompt and labels.
          patch.generation={plan:{budgetMicros:p.budgetMicros,total:p.total}};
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
        catch{return update("attention");}
      }
      return update("cancelled");
    }
    if(p.status==="running"){
      const item=await tasks.pending();
      if(!item?.runId){
        p=await tasks.checkReservation();
        return update(p.status==="attention"?"attention":"running");
      }
      const run=await remote(row).getRun({runId:item.runId});
      if(run.runId!==item.runId||run.version!=null&&run.version!==row.policy.version)return update("attention");
      if(["queued","accepted","pending","running","processing"].includes(run.status))return update("running");
      if(run.status==="waiting_for_review")return update("waiting_for_review",60000);
      if(run.status!=="completed"||typeof run.output?.exports?.reply!=="string"||run.output.exports.reply.length>14000)
        return update("attention");
      p=await tasks.complete({...item,reply:run.output.exports.reply,usageRunId:run.usageRunId});
    }
    if(readyToReview(p.status)){
      if(!p.accepted)return update("attention");
      // The owner sees a short receipt. Revisions stay outside the transcript.
      await store().saveTurn({uid,threadId,requestId,message:row.message,capability:"quiz.generate",reply:summary(p)});
      return update("completed");
    }
    if(p.status!=="ready")return update(p.status==="cancelled"?"cancelled":"attention");
    if(!generationEnabled())return update("attention");
    const fresh=generationPlan({uid,threadId:row.generation.originalThread,message:row.message},fail);
    if(fresh.preview.digest!==row.generation.digest)return update("attention");
    if(row.generation.originalThread){
      const thread=await store().getThread(uid,threadId,null,true);
      if(thread.thread?.archived)return update("attention");
    }
    // Defer known local quota waits before reserving. TeacherChat still
    // enforces the authoritative rolling and daily limits atomically.
    const limits=(await db.doc("mimoTeacherChatLimits/"+uid).get()).data();
    const current=now();
    if(limits?.day===new Date(current).toISOString().slice(0,10)){
      if(limits.count>=MAX_PER_DAY)return update("attention");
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
    }catch{
      // Even if the reply was lost, the reservation stays non-dispatchable.
      return update("attention");
    }
    p=await tasks.bind({...work,runId:submitted.runId});
    if(p.status==="cancelled"){
      await remote(row).cancelRun({runId:submitted.runId}).catch(()=>{});
      return update("cancelled");
    }
    return update("running");
  }
  return {step,review};
}
