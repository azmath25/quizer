import test from "node:test";
import assert from "node:assert/strict";
import {createBackgroundImportWorker} from "../../functions/src/prod1/background-import-worker.js";
import {assertImportWorker} from "../../functions/src/domain/import-worker-guard.js";
import {hash,Timestamp} from "../../functions/src/domain/runtime.js";

const JOB="job_test_001", OWNER="teacher_test_001";
function fixture(){
  let time=1700000000000, nextLease=0, failOnce=false;
  const records=[[{importItemKey:"key_1"}],[{importItemKey:"key_2"}]];
  const finish={order:["key_1","key_2"],title:"Quiz"};
  const manifest={finish,finishHash:hash(finish),batches:records.map((r,index)=>({
    index,keys:r.map(x=>x.importItemKey),digest:hash(r)
  }))};
  const docs=new Map([["jobs/"+JOB,{kind:"import",status:"queued",
    requestedBy:OWNER,backgroundJobId:JOB,input:{background:true,itemCount:2},
    manifest,importedKeys:[],progress:{processed:0},retryCount:0}]]);
  records.forEach((r,i)=>docs.set("jobs/"+JOB+"/intake/"+i,{digest:hash(r),payload:JSON.stringify(r)}));
  const job=()=>docs.get("jobs/"+JOB);
  const snapshot=p=>({exists:docs.has(p),data:()=>docs.get(p)});
  const db={doc:p=>({path:p,get:async()=>snapshot(p)}),async runTransaction(fn){
    const writes=new Map();
    const result=await fn({get:async ref=>snapshot(ref.path),set:(ref,value)=>writes.set(ref.path,value)});
    for(const [p,v] of writes)docs.set(p,v);
    return result;
  }};
  const batches=[],finishes=[];
  const ports={db,now:()=>time,uuid:()=>"lease_"+(++nextLease),
    authFor:async uid=>({uid,token:{email_verified:true}}),
    importBatch:async(auth,req)=>{
      assertImportWorker(job(),auth,time);
      batches.push(req);
      if(failOnce&&req.records[0].importItemKey==="key_2"){
        failOnce=false;throw Error("temporary database outage");
      }
      const importedKeys=[...new Set([...job().importedKeys,...req.records.map(r=>r.importItemKey)])];
      docs.set("jobs/"+JOB,{...job(),importedKeys,progress:{processed:importedKeys.length}});
    },
    finishImport:async(auth,req)=>{
      assertImportWorker(job(),auth,time);
      finishes.push(req);
      docs.set("jobs/"+JOB,{...job(),status:"succeeded"});
      return {quizId:"quiz_created"};
    }
  };
  return {docs,job,batches,finishes,ports,worker:createBackgroundImportWorker(ports),
    setFailOnce:()=>{failOnce=true;},advance:ms=>{time+=ms;}};
}
test("sealed import completes in order without a browser and cannot be reclaimed",async()=>{
  const f=fixture();
  assert.equal((await f.worker.runJob(JOB)).status,"succeeded");
  assert.deepEqual(f.batches.map(x=>x.records[0].importItemKey),["key_1","key_2"]);
  assert.equal(f.finishes.length,1);
  assert.equal((await f.worker.runJob(JOB)).status,"not_claimed");
  assert.equal(f.batches.length,2);
});
test("retry preserves receipts and uses the same deterministic request ID",async()=>{
  const f=fixture();f.setFailOnce();
  assert.equal((await f.worker.runJob(JOB)).status,"retry_pending");
  assert.deepEqual(f.job().importedKeys,["key_1"]);
  f.advance(1000);
  assert.equal((await f.worker.runJob(JOB)).status,"succeeded");
  assert.deepEqual(f.batches.map(x=>x.records[0].importItemKey),["key_1","key_2","key_2"]);
  assert.equal(f.batches[1].requestId,f.batches[2].requestId);
  assert.equal(f.finishes.length,1);
});
test("a live lease prevents a second worker from executing",async()=>{
  const f=fixture();
  Object.assign(f.job(),{status:"running",leaseOwner:"other_worker",
    leaseExpiresAt:Timestamp.fromMillis(f.ports.now()+60000)});
  assert.equal((await f.worker.runJob(JOB)).status,"not_claimed");
  assert.equal(f.batches.length,0);
  f.advance(60001);
  assert.equal((await f.worker.runJob(JOB)).status,"succeeded");
});
test("changed intake payload fails closed without importing or finishing",async()=>{
  const f=fixture();
  f.docs.get("jobs/"+JOB+"/intake/0").payload=JSON.stringify([{importItemKey:"key_1",unexpected:"edited"}]);
  assert.equal((await f.worker.runJob(JOB)).status,"failed");
  assert.equal(f.batches.length,0);
  assert.equal(f.finishes.length,0);
});
test("unsealed imports and maintenance cannot be claimed",async()=>{
  const f=fixture();
  f.docs.set("system/maintenance",{enabled:true});
  assert.equal((await f.worker.runJob(JOB)).status,"not_claimed");
  f.docs.delete("system/maintenance");
  delete f.job().manifest;
  assert.equal((await f.worker.runJob(JOB)).status,"not_claimed");
  assert.equal(f.batches.length,0);
});
test("worker fencing rejects missing, wrong and expired leases",()=>{
  const f=fixture(),now=f.ports.now();
  const job={...f.job(),status:"running",leaseOwner:"lease_good",leaseExpiresAt:Timestamp.fromMillis(now+5000)};
  for(const grant of [undefined,{jobId:JOB,leaseOwner:"wrong"},{jobId:"wrong",leaseOwner:"lease_good"}])
    assert.throws(()=>assertImportWorker(job,{uid:OWNER,backgroundImport:grant},now),/leased worker/);
  const valid={uid:OWNER,backgroundImport:{jobId:JOB,leaseOwner:"lease_good"}};
  assert.doesNotThrow(()=>assertImportWorker(job,valid,now));
  assert.throws(()=>assertImportWorker(job,valid,now+5000),/leased worker/);
});
