// Server only. The identity tombstones fence late callbacks and replayed starts.
// Neither an imported quiz nor Mimo's separate billing ledger belongs to this tree.
import {createHash} from "node:crypto";
import {linkDoc} from "./draft-agent.js";

export const PREVIEW_DAYS=30;
const hash=value=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const threadFence=(db,uid,id)=>db.doc("mimoQuizCleanup/"+hash([uid,id.toLowerCase()]));
export const activeQuiz=status=>["starting","running","waiting_for_review"].includes(status);
export const expiredQuiz=(row,now)=>Number.isFinite(row?.expiresAt)&&row.expiresAt<=now;
export function terminalQuiz(row,now){
  const {budgetMicros,total}=row.generation.plan;
  const expiresAt=now+PREVIEW_DAYS*86400000;
  return {message:null,nextAt:null,expiresAt,purgeAt:expiresAt,
    generation:{plan:{budgetMicros,total},linked:!!row.generation.originalThread}};
}

export function quizRetention({db,store,now=Date.now,fail}){
  const jobs=()=>db.collection("mimoChatJobs");
  // The manifest has at most 100 slots and 100 attempts. Read the IDs even
  // when the manifest is absent so a partial legacy removal leaves no orphans.
  async function purge(doc,uid,reason="deleted",threadId=null){
    return db.runTransaction(async tx=>{
      const row=(await tx.get(doc)).data();
      if(!row||row.uid!==uid)fail("JOB_NOT_FOUND");
      if(row.purged)return {deleted:true};
      if(!row.generation||threadId&&row.threadId!==threadId)fail("JOB_NOT_FOUND");
      if(activeQuiz(row.status))fail("JOB_ACTIVE");
      if(reason==="expired"&&!expiredQuiz(row,now()))return {deleted:false};
      const task=doc.collection("generation").doc(hash([uid,doc.id]));
      const manifest=(await tx.get(task)).data();
      if(manifest&&manifest.uid!==uid)fail("JOB_NOT_FOUND");
      const children=[];
      for(const name of ["receipts","revisions"]){
        const page=await tx.get(task.collection(name).select().limit(101));
        if(page.size>100)fail("CHECKPOINT_CORRUPT");
        children.push(...page.docs);
      }
      for(const child of children)tx.delete(child.ref);
      tx.delete(task);
      // Retain only the history cursor and request identity for idempotency.
      tx.set(doc,{uid,requestId:row.requestId,digest:row.digest,createdAt:row.createdAt,
        removed:true,purged:true,status:reason});
      return {deleted:true};
    });
  }

  // Persist an owner-authorized intent before crossing from Firestore into
  // Neon. Both deletion operations are idempotent, including after a crash.
  async function drain(ref){
    const marker=(await ref.get()).data();
    if(!marker?.pending)return {deleted:true};
    const {uid,threadId}=marker;
    if(ref.id!==threadFence(db,uid,threadId).id)fail("JOB_NOT_FOUND");
    if(!marker.chatDeleted){
      await store().deleteThread(uid,threadId);
      await linkDoc(db,uid,threadId).delete();
      await db.runTransaction(async tx=>{
        if((await tx.get(ref)).data()?.pending)tx.update(ref,{chatDeleted:true});
      });
    }
    const page=await jobs().where("generationThread","==",ref.id).limit(4).get();
    for(const job of page.docs)await purge(job.ref,uid,"deleted",threadId);
    if(page.size===4)return {deleted:true,threadId,cleanupPending:true};
    await ref.set({closed:true});
    return {deleted:true,threadId};
  }
  async function deleteThread(uid,threadId){
    threadId=threadId.toLowerCase();
    const ref=threadFence(db,uid,threadId);
    if(!(await ref.get()).exists){
      await store().getThread(uid,threadId,null,true);
      await db.runTransaction(async tx=>{
        if((await tx.get(ref)).exists)return;
        // Include previews created before generationThread existed. Project
        // metadata only. A thread can also contain unrelated chat jobs.
        const rows=await tx.get(jobs().where("threadId","==",threadId)
          .select("uid","status","generation.plan.total","generationThread"));
        for(const job of rows.docs){
          const row=job.data();
          if(row.uid!==uid||!row.generation)continue;
          if(activeQuiz(row.status))fail("JOB_ACTIVE");
          if(row.generationThread!==ref.id)tx.update(job.ref,{generationThread:ref.id});
        }
        tx.create(ref,{uid,threadId,pending:true,nextAt:now()});
      });
    }
    try{return await drain(ref);}
    catch{return {threadId,cleanupPending:true,deleted:false};}
  }
  async function sweep(){
    const current=now();
    const pending=await db.collection("mimoQuizCleanup").where("nextAt","<=",current).limit(3).get();
    for(const item of pending.docs){
      try{await drain(item.ref);}
      catch{
        await db.runTransaction(async tx=>{
          if((await tx.get(item.ref)).data()?.pending)tx.update(item.ref,{nextAt:now()+300000});
        });
        console.warn("quiz_delete_deferred");
      }
    }
    const due=await jobs().where("purgeAt","<=",current).limit(5).get();
    for(const item of due.docs){
      try{await purge(item.ref,item.data().uid,"expired");}
      catch{
        await db.runTransaction(async tx=>{
          const row=(await tx.get(item.ref)).data();
          if(row?.generation&&expiredQuiz(row,now()))tx.update(item.ref,{purgeAt:now()+300000});
        });
        console.warn("quiz_expiration_deferred");
      }
    }
  }
  return {deleteThread,purge,sweep};
}
