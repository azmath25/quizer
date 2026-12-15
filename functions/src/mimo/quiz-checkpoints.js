// Server-side checkpoint adapter. A trusted caller supplies a private collection,
// authenticated teacher and approved plan. No collection is selected at startup.
// Only a worker may bind a Mimo receipt or settle it. Never expose those methods
// or model usage inputs to the browser.
import {expiredQuiz,activeQuiz,threadFence} from "./quiz-retention.js";
import {createHash} from "node:crypto";
import {planQuiz,reserveBatch,finishBatch,cancelTask,fulfillment,assembleForReview} from "./quiz-task.js";

const hash=value=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const requireState=(ok,code)=>{if(!ok)throw Error(code);};
const validId=id=>typeof id==="string"&&/^[a-zA-Z0-9_-]{1,128}$/.test(id);
function progress(state){
  const {version,status,total,calls,budgetMicros,reservedMicros,duplicates,invalid}=state;
  return {version,status,total,calls,budgetMicros,reservedMicros,duplicates,invalid,...fulfillment(state)};
}

export function quizCheckpoints({tasks,auth,taskId,now=Date.now,parent=null}){
  const uid=auth?.uid;
  requireState(validId(uid)&&auth?.token?.email_verified===true,"AUTH_REQUIRED");
  requireState(validId(taskId),"INVALID_TASK");
  const ref=tasks.doc(hash([uid,taskId])),db=ref.firestore;
  const receipt=call=>ref.collection("receipts").doc(String(call));
  const revision=slot=>ref.collection("revisions").doc(slot.number+"_"+slot.revision);
  const transaction=(fn,reading=false)=>db.runTransaction(async tx=>{
    const role=(await tx.get(db.doc("roles/"+uid))).data();
    requireState(["teacher","admin"].includes(role?.role)&&role.aiEnabled!==false&&
      (role.accountStatus??"active")==="active","ROLE_REQUIRED");
    if(parent){
      const job=(await tx.get(parent)).data();
      requireState(job?.uid===uid&&job.generation&&!expiredQuiz(job,now()),"PREVIEW_GONE");
      if(reading){
        requireState(!(await tx.get(threadFence(db,uid,job.threadId))).exists,"PREVIEW_GONE");
      }else requireState(activeQuiz(job.status),"TASK_CHANGED");
    }
    const row=(await tx.get(ref)).data();
    if(row)requireState(row.uid===uid,"TASK_NOT_FOUND");
    return fn(tx,row);
  });
  const existing=(fn,reading=false)=>transaction((tx,row)=>{
    requireState(row,"TASK_NOT_FOUND");
    return fn(tx,row.state);
  },reading);
  const save=(tx,state)=>{
    tx.update(ref,{state,updatedAt:now()});
    return progress(state);
  };
  return {
    create(plan){
      const state=planQuiz(plan),digest=hash(state);
      return transaction((tx,row)=>{
        if(row){
          requireState(row.digest===digest,"REQUEST_ID_CONFLICT");
          return progress(row.state);
        }
        tx.create(ref,{uid,state,digest,updatedAt:now()});
        return progress(state);
      });
    },
    inspect(){
      return existing((_,state)=>progress(state));
    },
    // Redelivery returns a snapshot without work. Only the winning transaction
    // can issue a paid request, and it must do so outside the transaction.
    claim(version){
      return existing((tx,state)=>{
        if(version!==state.version||state.status!=="ready")return {progress:progress(state)};
        const next=reserveBatch(state,version);
        const result={progress:save(tx,next.state)};
        if(!next.work)return result;
        const {call,maxMicros}=next.work;
        const requestId="quiz_"+hash([uid,taskId,call]);
        tx.create(receipt(call),{requestId,call,maxMicros,version:next.state.version,
          status:"reserved",numbers:next.state.pending.numbers,createdAt:now()});
        return {...result,work:{...next.work,requestId}};
      });
    },
    // Unbound reservations must be reconciled by requestId, never resubmitted.
    pending(){
      return existing(async(tx,state)=>{
        if(!state.pending)return null;
        return (await tx.get(receipt(state.pending.call))).data();
      });
    },
    // Timeout is a signal to reconcile, never permission to re-dispatch.
    // A delayed response may still bind the original reservation.
    checkReservation(){
      return existing(async(tx,state)=>{
        if(state.status!=="running")return progress(state);
        const doc=receipt(state.pending.call),item=(await tx.get(doc)).data();
        requireState(item,"INVALID_RECEIPT");
        if(item.status!=="reserved"||now()-item.createdAt<150000)return progress(state);
        tx.update(doc,{status:"attention"});
        return save(tx,{...state,status:"attention",version:state.version+1});
      });
    },
    bind({call,requestId,runId}){
      return existing(async(tx,state)=>{
        requireState(Number.isSafeInteger(call)&&validId(runId),"INVALID_RECEIPT");
        const doc=receipt(call),item=(await tx.get(doc)).data();
        requireState(item&&item.requestId===requestId&&(!item.runId||item.runId===runId),"INVALID_RECEIPT");
        if(!item.runId){
          requireState(["reserved","attention"].includes(item.status)&&state.pending?.call===call,"TASK_CHANGED");
          if(state.status==="attention"){
            const next={...state,status:"running",version:state.version+1};
            tx.update(doc,{runId,status:"submitted",version:next.version});
            return save(tx,next);
          }
          // Record even a late receipt after cancellation for reconciliation.
          tx.update(doc,{runId,status:state.status==="cancelled"?"cancelled":"submitted"});
        }
        return progress(state);
      });
    },
    complete({call,requestId,runId,reply,usageRunId}){
      return existing(async(tx,state)=>{
        requireState(Number.isSafeInteger(call)&&validId(runId)&&typeof reply==="string","INVALID_RECEIPT");
        const doc=receipt(call),item=(await tx.get(doc)).data();
        requireState(item&&item.requestId===requestId&&item.runId===runId,"INVALID_RECEIPT");
        const digest=hash(reply);
        if(item.status==="settled"){
          requireState(item.digest===digest,"REQUEST_ID_CONFLICT");
          return item.result;
        }
        requireState(item.status==="submitted"&&state.version===item.version,"TASK_CHANGED");
        const result=finishBatch(state,item.version,call,reply);
        for(const record of result.revisions)tx.create(revision(record),record);
        const snapshot=save(tx,result.state);
        tx.update(doc,{status:"settled",digest,result:snapshot,settledAt:now(),
          ...(validId(usageRunId)?{usageRunId}:{})});
        return snapshot;
      });
    },
    cancel(version){
      return existing(async(tx,state)=>{
        const next=cancelTask(state,version);
        if(state.pending){
          const doc=receipt(state.pending.call),item=(await tx.get(doc)).data();
          if(item?.runId)tx.update(doc,{status:"cancelled"});
        }
        return save(tx,next);
      });
    },
    review(version,{allowPartial=false,interrupted=false}={}){
      return existing(async(tx,state)=>{
        requireState(state.version===version,"TASK_CHANGED");
        const refs=state.slots.filter(s=>s.revision).map(revision);
        const records=refs.length?(await tx.getAll(...refs)).map(s=>s.data()):[];
        requireState(records.every(Boolean),"REVISION_MISMATCH");
        // A terminal parent can expose its validated prefix without ever
        // accepting, retrying or rewriting an unresolved provider receipt.
        const view=interrupted&&allowPartial&&parent?{...state,pending:null,status:"stopped"}:state;
        return assembleForReview(view,records,{allowPartial:allowPartial===true});
      },true);
    },
  };
}
