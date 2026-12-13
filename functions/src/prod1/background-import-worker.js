import {randomUUID} from "node:crypto";
import {assert,id} from "../../shared/schema.js";
import {hash,millis,Timestamp} from "../domain/runtime.js";
import {assertImportWorker} from "../domain/import-worker-guard.js";

const LEASE_MS=590000; // longer than the 540s Cloud Function invocation limit
const MAX_ATTEMPTS=5;
export function createBackgroundImportWorker({db,authFor,importBatch,finishImport,now=Date.now,uuid=randomUUID}={}){
  assert(db?.doc&&db?.runTransaction&&[authFor,importBatch,finishImport,now,uuid].every(f=>typeof f==="function"),"FAILED_PRECONDITION","Trusted import worker ports required.");
  const get=async path=>{const s=await db.doc(path).get();return s.exists?s.data():null;};
  async function claim(jobId){
    return db.runTransaction(async tx=>{
      const ref=db.doc("jobs/"+jobId),maintenance=db.doc("system/maintenance");
      const [snap,hold]=await Promise.all([tx.get(ref),tx.get(maintenance)]);
      const job=snap.exists?snap.data():null;
      if(!job||job.kind!=="import"||job.input?.background!==true||!job.manifest)return null;
      if(hold.data()?.enabled||!["queued","running"].includes(job.status))return null;
      const at=now();
      if(job.status==="running"&&millis(job.leaseExpiresAt)>at)return null;
      const count=(job.retryCount??0)+1;
      if(count>MAX_ATTEMPTS){
        tx.set(ref,{...job,status:"failed",leaseOwner:null,leaseExpiresAt:null,
          updatedAt:Timestamp.fromMillis(at),completedAt:Timestamp.fromMillis(at),
          error:{reason:"IMPORT_RETRY_EXHAUSTED",message:"Import interrupted. Retry from Jobs."}});
        return null;
      }
      const lease=uuid(),next={...job,status:"running",leaseOwner:lease,
        leaseExpiresAt:Timestamp.fromMillis(at+LEASE_MS),retryCount:count,
        updatedAt:Timestamp.fromMillis(at),error:null};
      tx.set(ref,next);return next;
    });
  }
  async function release(jobId,lease,{yielded=false,terminal=false}={}){
    return db.runTransaction(async tx=>{
      const ref=db.doc("jobs/"+jobId),snap=await tx.get(ref),job=snap.data();
      if(job?.status!=="running"||job.leaseOwner!==lease)return false;
      const at=Timestamp.fromMillis(now());
      // Recover automatically on the next sweep, rather than overlapping
      // the still-running Cloud Function. A voluntary yield requeues.
      tx.set(ref,{...job,status:terminal?"failed":yielded?"queued":"running",
        leaseOwner:null,leaseExpiresAt:yielded||terminal?null:Timestamp.fromMillis(now()-1),
        retryCount:yielded?Math.max(0,(job.retryCount??1)-1):job.retryCount,
        updatedAt:at,...(terminal?{completedAt:at}:{}),
        error:yielded?null:{reason:terminal?"IMPORT_ACTION_REQUIRED":"IMPORT_RETRY_PENDING",
          message:terminal?"Import needs review. Retry from Jobs.":"Import interrupted; waiting for a safe retry."}});
      return true;
    });
  }
  async function runJob(jobId){
    id(jobId,"job ID");
    const claimed=await claim(jobId);if(!claimed)return {status:"not_claimed"};
    const lease=claimed.leaseOwner,started=now();
    const manifest=claimed.manifest;
    try{
      assert(claimed.backgroundJobId===jobId&&Array.isArray(manifest.batches)&&
        manifest.batches.length>0&&manifest.batches.length<=500&&
        hash(manifest.finish)===manifest.finishHash&&
        manifest.batches.flatMap(b=>b.keys).join(",")===manifest.finish.order.join(","),
        "FAILED_PRECONDITION","Sealed import manifest is invalid.");
      for(const batch of manifest.batches){
        if(now()-started>390000){await release(jobId,lease,{yielded:true});return {status:"yielded"};}
        const job=await get("jobs/"+jobId);
        const auth={...await authFor(claimed.requestedBy),backgroundImport:{jobId,leaseOwner:lease}};
        assert(auth.uid===claimed.requestedBy,"AUTH_REQUIRED","Import owner unavailable.");
        assertImportWorker(job,auth,now());
        assert(!(await get("system/maintenance"))?.enabled,"MAINTENANCE","Service in maintenance.");
        if(batch.keys.every(k=>(job.importedKeys??[]).includes(k)))continue;
        const stored=await get("jobs/"+jobId+"/intake/"+batch.index);
        assert(stored&&stored.digest===batch.digest&&typeof stored.payload==="string","FAILED_PRECONDITION","Sealed intake batch unavailable.");
        const records=JSON.parse(stored.payload);
        assert(hash(records)===batch.digest&&records.map(r=>r.importItemKey).join(",")===batch.keys.join(","),"VERSION_CONFLICT","Sealed intake batch changed.");
        const requestId="bgi_"+hash({jobId,index:batch.index,digest:batch.digest}).slice(0,40);
        await importBatch(auth,{apiVersion:2,action:"importProblemBatch",requestId,jobId,records});
      }
      const job=await get("jobs/"+jobId);
      const auth={...await authFor(claimed.requestedBy),backgroundImport:{jobId,leaseOwner:lease}};
      assertImportWorker(job,auth,now());
      assert(!(await get("system/maintenance"))?.enabled,"MAINTENANCE","Service in maintenance.");
      assert(job.progress.processed===job.input.itemCount&&manifest.finish.order.every(k=>job.importedKeys.includes(k)),"FAILED_PRECONDITION","Import receipts incomplete.");
      const requestId="bgf_"+hash({jobId,finishHash:manifest.finishHash}).slice(0,40);
      const result=await finishImport(auth,{apiVersion:2,action:"finishImportJob",requestId,jobId,...manifest.finish});
      return {status:"succeeded",result};
    }catch(error){
      const terminal=["ACCOUNT_DISABLED","ROLE_REQUIRED","EMAIL_UNVERIFIED","INVALID_FIELDS","VERSION_CONFLICT","RESOURCE_UNAVAILABLE"].includes(error?.reason);
      await release(jobId,lease,{terminal});
      return {status:terminal?"failed":"retry_pending"};
    }
  }
  return Object.freeze({runJob});
}
