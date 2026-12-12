import {assert} from "../../shared/schema.js";
import {millis} from "./runtime.js";
// Worker authority is attached by trusted server code, never request JSON.
export function assertImportWorker(job,auth,now=Date.now()){
  if(job?.input?.background!==true)return;
  assert(job.status==="running"&&typeof job.leaseOwner==="string"&&
    auth?.backgroundImport?.leaseOwner===job.leaseOwner&&
    auth.backgroundImport.jobId===job.backgroundJobId&&
    millis(job.leaseExpiresAt)>now,
    "FAILED_PRECONDITION","Background import must be processed by its leased worker.");
}
