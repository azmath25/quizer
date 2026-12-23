import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createBatchService,publicBatchStage} from "../src/mimo/batch.js";
const uid="teacherA",uid2="teacherB",secret="server_only_project_key_at_least_32_chars";
const PDF=Buffer.from("%PDF-1.7\nA mathematical sheet\n%%EOF");
const ART="11111111-1111-4111-8111-111111111111";
const runId=n=>"aaaaaaa1-aaaa-4aaa-8aaa-"+String(n).padStart(12,"0");
const digest=bytes=>createHash("sha256").update(bytes).digest("hex");
const auth=id=>({uid:id,token:{email_verified:true}});
const request=(id="request_batch_test_00001",overrides={})=>({
  requestId:id,fileName:"Algebra.pdf",contentType:"application/pdf",
  base64:PDF.toString("base64"),target:"quiz",pageStart:1,pageEnd:0,
  perPageUsd:0.15,totalUsd:1,...overrides,
});
function firestore(){
  const records=new Map([
    ["roles/"+uid,{role:"teacher",accountStatus:"active"}],
    ["roles/"+uid2,{role:"teacher",accountStatus:"active"}],
  ]);
  const snap=ref=>({
    exists:records.has(ref.path),data:()=>records.get(ref.path),
    id:ref.path.split("/").at(-1),
  });
  // Real Firestore serializes/retries overlapping transactions. Preserve
  // that atomic behavior in the concurrency test instead of allowing lost
  // array updates from an unrealistic in-memory mock.
  let transactionTail=Promise.resolve();
  const atomic=async fn=>{
    const previous=transactionTail;
    let release;
    transactionTail=new Promise(resolve=>{release=resolve;});
    await previous;
    try{return await fn({
      get:async ref=>snap(ref),
      set:(ref,data)=>records.set(ref.path,data),
      create:(ref,data)=>{if(records.has(ref.path))throw Error("duplicate create");records.set(ref.path,data);},
      update:(ref,data)=>records.set(ref.path,{...records.get(ref.path),...data}),
    });}finally{release();}
  };
  const doc=path=>({
    path,get:async()=>snap({path}),
    update:async data=>records.set(path,{...records.get(path),...data}),
    set:async (data,opts)=>records.set(path,opts?.merge?{...records.get(path),...data}:data),
  });
  return {
    records,doc,
    runTransaction:atomic,
    collection:name=>({
      where:(key,op,val)=>{
        const query=(orderField=null,direction="asc")=>({
          orderBy:(field,dir="asc")=>query(field,dir),
          limit:n=>({
            get:async()=>({docs:[...records.entries()]
              .filter(([k,v])=>k.startsWith(name+"/")&&k.split("/").length===2&&
                (op==="in"?Array.isArray(val)&&val.includes(v[key]):op==="=="&&v[key]===val))
              .sort((a,b)=>orderField
                ?(direction==="desc"?-1:1)*String(a[1][orderField]||"").localeCompare(
                  String(b[1][orderField]||"")):0)
              .slice(0,n).map(([k,v])=>({id:k.split("/").at(-1),data:()=>v}))}),
          }),
        });
        return query();
      },
    }),
  };
}
const json=(obj,code=200)=>new Response(JSON.stringify(obj),{
  status:code,headers:{"content-type":"application/json"},
});
const extracted=n=>({
  schema:"mimo.extracted_page.v1",quality_status:"review_required",
  questions:[{printed_number:String(n),statement_latex:"2x=4",
    question_type:"short_answer",options:[],answer:null,
    has_figure:false,figure_description:null,diagram_requires_reconstruction:false,
    continuation:"complete",review_required:true,review_reasons:["Missing answer"],
    uncertain_spans:[]}],
});
function upstream(requests=[]){
  return async (url,options)=>{
    requests.push({url,options});
    if(url.endsWith("/v1/integrations/artifacts")&&options.method==="POST")
      return json({id:ART,checksum_sha256:digest(PDF)},201);
    if(url.endsWith("/ingest"))return json({page_count:3});
    if(url.endsWith("/runs")&&options.method==="POST"){
      const input=JSON.parse(options.body);
      const page=input.input.page_number||1;
      return json({id:runId(page),status:"queued"},201);
    }
    const matched=/\/v1\/runs\/([0-9a-f-]+)$/.exec(url);
    if(matched){
      const n=Number(matched[1].slice(-12));
      return json({id:runId(n),status:"completed",output:{
        exports:{extracted_page_json:JSON.stringify(extracted(n))},
        nodes:{compile_png:{status:"skipped"}},
      }});
    }
    throw Error("Unexpected Mimo route: "+url);
  };
}
const service=(db=firestore(),fetchImpl=upstream(),now=()=>Date.parse("2026-11-07T09:00:00Z"))=>
  createBatchService({db,projectKey:secret,fetchImpl,now,legacyPages:true});

test("one PDF upload creates durable whole-document parent and owner-scoped history",async()=>{
  const calls=[],db=firestore(),app=service(db,upstream(calls));
  const started=await app.start({auth:auth(uid),data:request()});
  assert.equal(started.pageCount,3);
  assert.equal(calls.length,2,"upload and ingest only, no AI calls in browser request");
  const list=await app.list({auth:auth(uid),data:{limit:10}});
  assert.equal(list.jobs.length,1);
  assert.equal(list.jobs[0].jobId,started.jobId);
  const same=await app.start({auth:auth(uid),data:request()});
  assert.equal(same.jobId,started.jobId);
  assert.equal(calls.length,2,"same id must not upload again");
  await assert.rejects(app.status({auth:auth(uid2),data:{jobId:started.jobId}}),
    {code:"JOB_NOT_FOUND"});
  await assert.rejects(app.start({auth:auth(uid),data:request(undefined,{
    target:"bank",
  })}),{code:"REQUEST_ID_CONFLICT"});
});

test("scheduled sweeps dispatch every page once and save individually validated checkpoints",async()=>{
  const db=firestore(),calls=[],app=service(db,upstream(calls));
  const started=await app.start({auth:auth(uid),data:request("request_batch_test_00002")});
  await app.sweep();
  assert.equal(calls.filter(x=>x.url.endsWith("/runs")&&
    x.options.method==="POST").length,1,
    "only one PDF page is admitted initially to avoid vision API bursts");
  for(let i=0;i<12;i++)await app.sweep();
  const done=await app.status({auth:auth(uid),data:{jobId:started.jobId}});
  assert.equal(done.state,"ready_review");
  assert.equal(done.completed,3);
  assert.equal(done.reservedUsd,0.45);
  assert.equal(calls.filter(x=>x.url.endsWith("/runs")&&x.options.method==="POST").length,3);
  for(let i=1;i<=3;i++){
    const page=await app.getPage({auth:auth(uid),data:{jobId:started.jobId,pageNumber:i}});
    assert.equal(page.page.questions[0].printed_number,String(i));
    assert.equal(page.page.source.page_number,i);
    assert.equal(page.page.source.sha256,digest(PDF));
  }
  const noExtra=calls.length;
  await app.sweep();
  assert.equal(calls.length,noExtra);
});

test("hard total budget is enforced before a new run, with no hidden extra dispatch",async()=>{
  const db=firestore(),calls=[],app=service(db,upstream(calls));
  const job=await app.start({auth:auth(uid),data:request("request_batch_test_00003",{
    totalUsd:0.3,
  })});
  for(let i=0;i<8;i++)await app.sweep();
  const state=await app.status({auth:auth(uid),data:{jobId:job.jobId}});
  assert.equal(state.state,"budget_exhausted");
  assert.equal(state.completed,2);
  assert.equal(state.reservedUsd,0.3);
  assert.equal(calls.filter(x=>x.url.endsWith("/runs")&&x.options.method==="POST").length,2);
});

test("invalid budgets, impersonated users and unsupported fields are rejected before upload",async()=>{
  const db=firestore(),calls=[],app=service(db,upstream(calls));
  for(const extra of [
    {totalUsd:1000},{perPageUsd:0.7},{perPageUsd:0},{pageStart:0},
    {pageEnd:101},{target:"public"},{workflowId:"foreign"},
  ])await assert.rejects(app.start({auth:auth(uid),data:request("request_batch_bad_00001",extra)}),
    {code:"INVALID_FIELDS"});
  db.records.set("roles/"+uid,{role:"student"});
  await assert.rejects(app.start({auth:auth(uid),data:request("request_batch_bad_00002")}),
    {code:"ROLE_REQUIRED"});
  assert.equal(calls.length,0);
});

test("timeout after start leaves fenced attention state and does not retry paid job",async()=>{
  const db=firestore(),calls=[],fake=upstream(calls);
  const app=service(db,async(url,options)=>{
    if(url.endsWith("/runs")&&options.method==="POST")throw Error("Provider timed out");
    return fake(url,options);
  });
  const job=await app.start({auth:auth(uid),data:request("request_batch_test_00004")});
  await app.sweep();
  const state=await app.status({auth:auth(uid),data:{jobId:job.jobId}});
  assert.equal(state.state,"attention");
  assert.equal(state.pages[0].state,"attention");
  await app.sweep();
  assert.equal(calls.filter(x=>x.url.endsWith("/runs")&&x.options.method==="POST").length,0);
});

test("teacher review is durable, rejects conflicting saves and prepares only fully approved import",async()=>{
  const db=firestore(),app=service(db,upstream());
  const created=await app.start({auth:auth(uid),data:request("request_batch_review_00005")});
  for(let i=0;i<8;i++)await app.sweep();
  const one=await app.getPage({auth:auth(uid),
    data:{jobId:created.jobId,pageNumber:1}});
  assert.equal(one.review,null);
  assert.equal(one.reviewVersion,0);
  await assert.rejects(app.prepared({auth:auth(uid),data:{jobId:created.jobId}}),
    {code:"REVIEW_INCOMPLETE"});
  for(let page=1;page<=3;page++){
    const result=await app.getPage({auth:auth(uid),data:{jobId:created.jobId,pageNumber:page}});
    const decision={
      itemId:"page"+page+"_item1",action:"approve",
      edits:{statement_latex:"Solve 2x=4",options:[],answer:"2",
        figure_description:null},
      figure_assets:{},verified_against_source:true,
      manual_marking_confirmed:false,reason:null,
    };
    const saved=await app.reviewPage({auth:auth(uid),data:{
      jobId:created.jobId,pageNumber:page,
      sourceSha256:result.page.source.sha256,
      expectedVersion:0,decisions:[decision],
    }});
    assert.equal(saved.approvedCount,1);
    assert.equal(saved.reviewVersion,1);
    await assert.rejects(app.reviewPage({auth:auth(uid),data:{
      jobId:created.jobId,pageNumber:page,
      sourceSha256:result.page.source.sha256,
      expectedVersion:0,decisions:[decision],
    }}),{code:"REVIEW_VERSION_CONFLICT"});
  }
  const prepared=await app.prepared({auth:auth(uid),data:{jobId:created.jobId}});
  assert.equal(prepared.items.length,3);
  assert.equal(prepared.published,false);
  assert.equal((prepared.latex.match(/begin\{problem\}/g)||[]).length,3);
  await assert.rejects(app.prepared({auth:auth(uid2),data:{jobId:created.jobId}}),
    {code:"JOB_NOT_FOUND"});
});

test("review cannot bind a forged or other-user private image asset",async()=>{
  const db=firestore(),app=service(db,upstream());
  const job=await app.start({auth:auth(uid),data:request("request_batch_review_00006")});
  for(let i=0;i<8;i++)await app.sweep();
  const page=await app.getPage({auth:auth(uid),
    data:{jobId:job.jobId,pageNumber:1}});
  await assert.rejects(app.reviewPage({auth:auth(uid),data:{
    jobId:job.jobId,pageNumber:1,sourceSha256:page.page.source.sha256,
    expectedVersion:0,decisions:[{
      itemId:"page1_item1",action:"approve",
      edits:{statement_latex:"2x=4",options:[],answer:"2",figure_description:null},
      figure_assets:{"diagram.png":"ast_not_owned"},
      verified_against_source:true,manual_marking_confirmed:false,reason:null,
    }],
  }}),{code:"INVALID_FIGURE_ASSET"});
});

test("serialized PDF page claims never reserve beyond the per-document hard cap",async()=>{
  const db=firestore(),calls=[],app=service(db,upstream(calls));
  const created=await app.start({auth:auth(uid),data:request(
    "request_batch_test_parallel_reservation_007",{totalUsd:0.30},
  )});
  await app.sweep();
  const first=await app.status({auth:auth(uid),data:{jobId:created.jobId}});
  assert.equal(first.reservedUsd,0.15);
  assert.equal(calls.filter(x=>x.url.endsWith("/runs")&&x.options.method==="POST").length,1);
  for(let i=0;i<8;i++)await app.sweep();
  const state=await app.status({auth:auth(uid),data:{jobId:created.jobId}});
  assert.equal(state.reservedUsd,0.3);
  assert.equal(calls.filter(x=>x.url.endsWith("/runs")&&x.options.method==="POST").length,2);
  assert.equal(state.state,"budget_exhausted");
});

test("public progress uses only allowlisted Mimo stage identifiers",()=>{
  const result=publicBatchStage({
    node_tasks:[
      {node_id:"processor",status:"completed",content:"secret input"},
      {node_id:"extract",status:"completed",prompt:"sensitive math"},
      {node_id:"verify",status:"completed"},
      {node_id:"tikz_source",status:"running"},
      {node_id:"private_token",status:"completed"},
    ],
  });
  assert.deepEqual(result,{id:"tikz_source",status:"running"});
  assert.deepEqual(publicBatchStage({node_tasks:[{node_id:"compiler",status:"complete"}]}),
    {id:"processor",status:"pending"});
  assert.deepEqual(publicBatchStage({checkpoints:[{node_id:"compile_png",status:"completed"}]}),
    {id:"compile_png",status:"completed"});
  assert.equal(JSON.stringify(result).includes("sensitive"),false);
});

test("P1 diagram-bearing PDF yields authenticated compiled PNG preview without replay",async()=>{
  const db=firestore(),requests=[];
  const base=upstream(requests);
  const png=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0,0,0,0,0]);
  const transport=async(url,options)=>{
    if(url.endsWith("/artifacts/compile_png?index=0")){
      return new Response(png,{status:200,headers:{"content-type":"image/png"}});
    }
    const response=await base(url,options);
    if(/\/v1\/runs\/[a-f0-9-]+$/.test(url)){
      const data=await response.json();
      const n=Number(data.id.slice(-12));
      const question=extracted(n);
      question.questions[0].has_figure=true;
      question.questions[0].figure_description="Graph of y=x on coordinates";
      question.questions[0].diagram_requires_reconstruction=true;
      data.output.exports.extracted_page_json=JSON.stringify(question);
      data.output.nodes.compile_png.status="completed";
      return json(data);
    }
    return response;
  };
  const app=service(db,transport);
  const started=await app.start({auth:auth(uid),
    data:request("p1_figure_complete_test_00000001")});
  for(let i=0;i<9;i++)await app.sweep();
  const state=await app.status({auth:auth(uid),data:{jobId:started.jobId}});
  assert.equal(state.state,"ready_review");
  assert.equal(state.pages[0].hasReconstruction,true);
  const page=await app.getPage({auth:auth(uid),
    data:{jobId:started.jobId,pageNumber:1}});
  assert.equal(page.hasReconstruction,true);
  assert.equal(page.page.questions[0].has_figure,true);
  const compiled=await app.image({auth:auth(uid),
    data:{jobId:started.jobId,pageNumber:1}});
  assert.equal(compiled.contentType,"image/png");
  assert.deepEqual(Buffer.from(compiled.base64,"base64"),png);
  assert.equal(compiled.byteLength,png.length);
  assert.equal(compiled.sha256,digest(png));
  await assert.rejects(app.image({auth:auth(uid2),
    data:{jobId:started.jobId,pageNumber:1}}),{code:"JOB_NOT_FOUND"});
  const dispatched=requests.filter(x=>x.url.endsWith("/runs")&&x.options.method==="POST").length;
  await app.sweep();
  assert.equal(requests.filter(x=>x.url.endsWith("/runs")&&x.options.method==="POST").length,dispatched,
    "checkpointed successful pages must not call paid model twice");
});

test("owner checks known attention run IDs without creating new paid runs",async()=>{
  const db=firestore(),calls=[],fallback=upstream(calls);
  let remoteStatus="failed";
  const fetchImpl=async(url,options)=>{
    if(url.endsWith("/v1/runs/"+runId(1))){
      calls.push({url,options});
      if(remoteStatus==="failed")return json({id:runId(1),status:"failed",
        output:{error_code:"provider_rate_limited",upstream_http_status:429}});
    }
    return fallback(url,options);
  };
  const app=service(db,fetchImpl);
  const started=await app.start({auth:auth(uid),
    data:request("request_reconcile_20261107_001")});
  await app.sweep();
  await app.sweep();
  const failed=await app.status({auth:auth(uid),data:{jobId:started.jobId}});
  assert.equal(failed.state,"attention");
  assert.equal(failed.pages[0].error,"MIMO_RUN_FAILED");
  assert.equal(failed.pages[0].diagnosticCode,"provider_rate_limited");
  assert.equal(failed.pages[1].state,"queued");
  const postCount=()=>calls.filter(c=>c.options?.method==="POST"&&c.url.endsWith("/runs")).length;
  assert.equal(postCount(),1);
  await assert.rejects(app.reconcile({auth:auth(uid2),data:{jobId:started.jobId}}),
    {code:"JOB_NOT_FOUND"});
  const checked=await app.reconcile({auth:auth(uid),data:{jobId:started.jobId}});
  assert.equal(checked.checkedExistingRuns,1);
  assert.equal(checked.neverStartedNewRuns,true);
  assert.equal(checked.state,"attention");
  assert.equal(postCount(),1,"a definitively failed run must not be auto-resubmitted");
  // A definitively failed Mimo run remains failed on reconciliation.
  const stillFailed=await app.status({auth:auth(uid),data:{jobId:started.jobId}});
  assert.equal(stillFailed.pages[0].error,"MIMO_RUN_FAILED");
  assert.equal(postCount(),1);
});

test("late completion is recovered only for a previously uncertain status check",async()=>{
  const db=firestore(),calls=[],fallback=upstream(calls);
  let ambiguous=true;
  const fn=async(url,options)=>{
    if(url.endsWith("/v1/runs/"+runId(1))&&ambiguous)
      throw new Error("ambiguous GET response");
    return fallback(url,options);
  };
  const app=service(db,fn);
  const job=await app.start({auth:auth(uid),
    data:request("request_late_completed_001")});
  await app.sweep();await app.sweep();
  const uncertain=await app.status({auth:auth(uid),data:{jobId:job.jobId}});
  assert.equal(uncertain.pages[0].error,"MIMO_OUTCOME_UNKNOWN");
  assert.equal(uncertain.pages[0].state,"attention");
  ambiguous=false;
  const restored=await app.reconcile({auth:auth(uid),data:{jobId:job.jobId}});
  assert.equal(restored.pages[0].state,"completed");
  assert.equal(restored.pages[1].state,"queued");
  const postCount=calls.filter(x=>x.options?.method==="POST"&&x.url.endsWith("/runs")).length;
  assert.equal(postCount,1);
  assert.equal((await app.getPage({auth:auth(uid),
    data:{jobId:job.jobId,pageNumber:1}})).page.questions.length,1);
});

test("unknown dispatch without a run ID is not replayed by reconciliation",async()=>{
  const db=firestore(),calls=[],fallback=upstream(calls);
  const app=service(db,async(url,options)=>{
    if(url.endsWith("/runs")&&options?.method==="POST")throw Error("timeout");
    return fallback(url,options);
  });
  const job=await app.start({auth:auth(uid),
    data:request("request_unknown_reconcile_001")});
  await app.sweep();
  const old=await app.status({auth:auth(uid),data:{jobId:job.jobId}});
  assert.equal(old.pages[0].runId,null);
  assert.equal(old.pages[0].state,"attention");
  const before=calls.length;
  const checked=await app.reconcile({auth:auth(uid),data:{jobId:job.jobId}});
  assert.equal(checked.checkedExistingRuns,0);
  assert.equal(checked.state,"attention");
  assert.equal(calls.length,before);
});

test("reconciliation reattaches an existing still-running job without dispatching again",async()=>{
  const db=firestore(),calls=[],fallback=upstream(calls);
  let ambiguous=true;
  const fn=async(url,options)=>{
    if(url.endsWith("/v1/runs/"+runId(1))){
      calls.push({url,options});
      if(ambiguous)throw new Error("ambiguous GET response");
      return json({id:runId(1),status:"running"});
    }
    return fallback(url,options);
  };
  const app=service(db,fn);
  const job=await app.start({auth:auth(uid),
    data:request("request_reattach_running_001")});
  await app.sweep();await app.sweep();
  const paused=await app.status({auth:auth(uid),data:{jobId:job.jobId}});
  assert.equal(paused.pages[0].state,"attention");
  ambiguous=false;
  const checked=await app.reconcile({auth:auth(uid),data:{jobId:job.jobId}});
  assert.equal(checked.pages[0].state,"submitted");
  assert.equal(checked.state,"running");
  assert.equal(calls.filter(x=>x.options?.method==="POST"&&x.url.endsWith("/runs")).length,1);
});


test("attention backlog cannot starve a newly runnable document",async()=>{
  const db=firestore(),calls=[],app=service(db,upstream(calls));
  for(let i=0;i<7;i++){
    const id=digest(Buffer.from("old-attention-"+i));
    db.records.set("mimoBatchJobs/"+id,{
      jobId:id,state:"attention",updatedAt:"2026-11-07T01:00:00Z",
      pages:[{number:1,state:"attention"}],needsAttentionPolling:false,
    });
  }
  const job=await app.start({auth:auth(uid),data:request("fairness_new_job_20261108")});
  const swept=await app.sweep();
  const state=await app.status({auth:auth(uid),data:{jobId:job.jobId}});
  assert.equal(swept.visited,1);
  assert.equal(state.pages[0].state,"submitted");
  assert.equal(calls.filter(c=>c.options?.method==="POST"&&c.url.endsWith("/runs")).length,1);
});


test("fair updatedAt rotation visits later runnable jobs without duplicate paid dispatch",async()=>{
  let clock=Date.parse("2026-11-07T09:00:00Z");
  const db=firestore(),calls=[],app=service(db,upstream(calls),()=>clock);
  for(let i=0;i<8;i++){
    const id=digest(Buffer.from("round-robin-"+i));
    db.records.set("mimoBatchJobs/"+id,{
      jobId:id,uid,artifactId:ART,documentPages:1,
      contentType:"application/pdf",digest:digest(PDF),target:"quiz",
      state:"running",perPageUsd:0.15,totalUsd:0.15,reservedUsd:0,
      updatedAt:new Date(clock-8000+i*1000).toISOString(),
      pages:[{number:1,state:"queued",runId:null}],
      needsAttentionPolling:false,
    });
  }
  clock+=20000;
  assert.equal((await app.sweep(4)).visited,4);
  clock+=60000;
  assert.equal((await app.sweep(4)).visited,4);
  const dispatched=[...db.records.entries()]
    .filter(([name])=>name.startsWith("mimoBatchJobs/"))
    .filter(([,job])=>job.pages[0].state==="submitted").length;
  assert.equal(dispatched,8);
  assert.equal(calls.filter(c=>c.options?.method==="POST"&&c.url.endsWith("/runs")).length,8);
});


test("rate-limited known run shows scheduled retry and never resubmits",async()=>{
  const db=firestore(),calls=[],base=upstream(calls),app=service(db,async(url,options)=>{
    if(url.endsWith("/v1/runs/"+runId(1)))return json({
      id:runId(1),status:"queued",next_attempt_at:"2026-11-07T10:00:00Z",
      rate_limit_deferrals:2,
    });
    return base(url,options);
  });
  const job=await app.start({auth:auth(uid),data:request("quota_wait_20261108_test")});
  await app.sweep();
  await app.sweep();
  const state=await app.status({auth:auth(uid),data:{jobId:job.jobId}});
  assert.equal(state.pages[0].state,"submitted");
  assert.equal(state.pages[0].retryAt,"2026-11-07T10:00:00Z");
  assert.equal(state.pages[0].retryCount,2);
  assert.equal(calls.filter(c=>c.url.endsWith("/runs")&&c.options?.method==="POST").length,1);
  assert.equal(calls.filter(c=>c.url.includes("/timeline")).length,0);
});


test("historical Mimo RPM review is classified safely without exposing raw errors",async()=>{
  const db=firestore(),base=upstream(),app=service(db,async(url,options)=>{
    if(url.endsWith("/v1/runs/"+runId(1)))return json({
      id:runId(1),status:"waiting_for_review",
      output:{status:"waiting_for_review",reason:"RPM deferral requires operator review"},
    });
    return base(url,options);
  });
  const job=await app.start({auth:auth(uid),data:request("legacy_quota_20261108_test")});
  await app.sweep();await app.sweep();
  const state=await app.status({auth:auth(uid),data:{jobId:job.jobId}});
  assert.equal(state.state,"attention");
  assert.equal(state.pages[0].diagnosticCode,"provider_rate_limited");
  assert.equal(state.pages[1].state,"queued");
});

test("completed Mimo run with empty QA export is rescued for manual review without another paid run",async()=>{
  const db=firestore(),calls=[],base=upstream(calls);
  let statusUncertain=true;
  const fetchImpl=async(url,options)=>{
    if(url.endsWith("/v1/runs/"+runId(1))){
      calls.push({url,options});
      if(statusUncertain)throw Error("GET timed out after completed remote execution");
      return json({
        id:runId(1),status:"completed",
        output:{
          exports:{extracted_page_json:""},
          nodes:{
            extract:{status:"completed",result:{
              kind:"text",content:JSON.stringify(extracted(1)),
            }},
            verify:{status:"completed",result:{kind:"text",content:""}},
            compile_png:{status:"skipped"},
          },
        },
      });
    }
    return base(url,options);
  };
  const app=service(db,fetchImpl);
  const started=await app.start({auth:auth(uid),
    data:request("recover_empty_verify_batch_20261108")});
  await app.sweep(); // submit one paid run
  await app.sweep(); // GET loses response, now needs action
  let status=await app.status({auth:auth(uid),data:{jobId:started.jobId}});
  assert.equal(status.pages[0].state,"attention");
  statusUncertain=false;
  const postsBefore=calls.filter(x=>x.url.endsWith("/runs")&&x.options.method==="POST").length;
  const result=await app.reconcile({auth:auth(uid),data:{jobId:started.jobId}});
  assert.equal(result.pages[0].state,"completed");
  assert.equal(result.pages[0].recoveredFromCheckpoint,true);
  assert.equal(result.pages[0].questionCount,1);
  const recovered=await app.getPage({auth:auth(uid),data:{
    jobId:started.jobId,pageNumber:1,
  }});
  assert.equal(recovered.page.quality_status,"review_required");
  assert.equal(recovered.page.questions[0].review_required,true);
  assert.match(recovered.page.questions[0].review_reasons.at(-1),
    /Independent AI verification returned no visible output/);
  assert.equal(result.neverStartedNewRuns,true);
  assert.equal(calls.filter(x=>x.url.endsWith("/runs")&&x.options.method==="POST").length,
    postsBefore,"reconciliation MUST NOT submit another paid run");
});

test("completed Mimo run with invalid final QA is NOT silently replaced by earlier extraction",async()=>{
  const db=firestore(),calls=[],base=upstream(calls);
  const app=service(db,async(url,options)=>{
    if(url.endsWith("/v1/runs/"+runId(1)))return json({
      id:runId(1),status:"completed",output:{
        exports:{extracted_page_json:"this is not JSON"},
        nodes:{
          extract:{status:"completed",result:{
            kind:"text",content:JSON.stringify(extracted(1)),
          }},
          verify:{status:"completed",result:{kind:"text",content:""}},
        },
      },
    });
    return base(url,options);
  });
  const started=await app.start({auth:auth(uid),
    data:request("reject_invalid_verified_final_20261108")});
  await app.sweep();
  await app.sweep();
  const status=await app.status({auth:auth(uid),data:{jobId:started.jobId}});
  assert.equal(status.pages[0].state,"attention");
  assert.equal(status.pages[0].error,"MIMO_INVALID_EXTRACTION");
  assert.equal(calls.filter(x=>x.url.endsWith("/runs")&&x.options.method==="POST").length,
    1);
});

test("new v1 export contract completes page review even if independent QA is empty",async()=>{
  const db=firestore(),calls=[],fallback=upstream(calls);
  const model=async(url,options)=>{
    if(url.endsWith("/v1/runs/"+runId(2)))return json({
      id:runId(2),status:"completed",
      output:{
        exports:{
          extracted_page_json:JSON.stringify(extracted(6)),
          verified_page_json:"",
        },
        nodes:{
          extract:{status:"completed",result:{
            kind:"text",content:JSON.stringify(extracted(6)),
          }},
          verify:{status:"completed",result:{kind:"text",content:""}},
          compile_png:{status:"skipped"},
        },
      },
    });
    return fallback(url,options);
  };
  const app=service(db,model);
  const job=await app.start({auth:auth(uid),data:request(
    "new_version1_extract_export_20261108",{pageStart:2,pageEnd:2})});
  await app.sweep();await app.sweep();
  const state=await app.status({auth:auth(uid),data:{jobId:job.jobId}});
  assert.equal(state.state,"ready_review");
  assert.equal(state.completed,1);
  assert.equal(state.pages[0].recoveredFromCheckpoint,false);
  assert.equal(state.pages[0].verificationUnusable,true);
  const result=await app.getPage({auth:auth(uid),data:{jobId:job.jobId,pageNumber:2}});
  assert.equal(result.page.questions.length,1);
  assert.equal(result.page.questions[0].printed_number,"6");
  assert.equal(result.page.quality_status,"review_required");
  assert.equal(result.verificationUnusable,true);
  const posts=calls.filter(x=>x.url.endsWith("/runs")&&x.options?.method==="POST");
  assert.equal(posts.length,1);
  assert.equal(JSON.parse(posts[0].options.body).version,1);
  await app.sweep();
  assert.equal(calls.filter(x=>x.url.endsWith("/runs")&&x.options?.method==="POST").length,1,
    "completed checkpoint must not trigger another provider call");
});

test("new v1 contract uses valid independent QA without changing original PDF records",async()=>{
  const db=firestore(),calls=[],fallback=upstream(calls);
  const first=extracted(1),verified=extracted(1);
  verified.questions[0].statement_latex="Corrected formula $x^2+9x=36$";
  const app=service(db,async(url,options)=>{
    if(url.endsWith("/v1/runs/"+runId(1)))return json({
      id:runId(1),status:"completed",
      output:{
        exports:{
          extracted_page_json:JSON.stringify(first),
          verified_page_json:JSON.stringify(verified),
        },
        nodes:{compile_png:{status:"skipped"}},
      },
    });
    return fallback(url,options);
  });
  const job=await app.start({auth:auth(uid),data:request(
    "new_version1_verified_20261108",{pageStart:1,pageEnd:1})});
  await app.sweep();await app.sweep();
  const done=await app.status({auth:auth(uid),data:{jobId:job.jobId}});
  assert.equal(done.state,"ready_review");
  assert.equal(done.pages[0].verificationUnusable,false);
  const page=await app.getPage({auth:auth(uid),
    data:{jobId:job.jobId,pageNumber:1}});
  assert.equal(page.page.questions[0].statement_latex,
    verified.questions[0].statement_latex);
  assert.equal(page.review,null,"no automatic teacher approval");
});

test("duplicate completed-run polling cannot erase an existing teacher review",async()=>{
  const db=firestore(),calls=[],app=service(db,upstream(calls));
  const job=await app.start({auth:auth(uid),data:request(
    "checkpoint_create_once_no_review_clobber_20261108",
    {pageStart:1,pageEnd:1},
  )});
  await app.sweep();await app.sweep();
  const parentKey="mimoBatchJobs/"+job.jobId;
  const pageKey="mimoBatchPages/"+digest(Buffer.from(job.jobId+":1"));
  const original=db.records.get(pageKey);
  assert.ok(original);
  const savedReview={schema:"test.review",edits:["preserve these notes"]};
  db.records.set(pageKey,{...original,review:savedReview,reviewVersion:7});
  const prior=db.records.get(parentKey);
  db.records.set(parentKey,{
    ...prior,state:"running",needsAttentionPolling:false,
    pages:prior.pages.map(p=>({...p,state:"submitted"})),
  });
  const postsBefore=calls.filter(x=>x.url.endsWith("/runs")&&x.options?.method==="POST").length;
  await app.sweep(); // same completed remote run, duplicated owner/scheduler poll
  const record=db.records.get(pageKey);
  assert.deepEqual(record.review,savedReview);
  assert.equal(record.reviewVersion,7);
  assert.equal((await app.status({auth:auth(uid),data:{jobId:job.jobId}})).state,
    "ready_review");
  assert.equal(calls.filter(x=>x.url.endsWith("/runs")&&x.options?.method==="POST").length,
    postsBefore);
});

test("T1: PNG retrieval uses authenticated Mimo GET and never makes a new run",async()=>{
  const db=firestore(),calls=[],fallback=upstream(calls);
  const png=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0,0,0,0,0]);
  const fetchImpl=async(url,opts)=>{
    if(url.endsWith("/artifacts/compile_png?index=0")){
      calls.push({url,options:opts});
      assert.match(url,/\/v1\/runs\/[a-f0-9-]{36}\/artifacts\/compile_png\?index=0$/);
      assert.equal(opts.method,"GET");
      assert.equal(opts.headers.Accept,"image/png");
      assert.equal(opts.headers.Authorization,"Bearer "+secret);
      return new Response(png,{headers:{"content-type":"image/png"}});
    }
    const r=await fallback(url,opts);
    if(/\/v1\/runs\/[a-f0-9-]{36}$/.test(url)){
      const data=await r.json();
      data.output.nodes.compile_png.status="completed";
      return json(data);
    }
    return r;
  };
  const app=service(db,fetchImpl);
  const started=await app.start({auth:auth(uid),
    data:request("t1_artifact_scope_read_only_20261108",
      {pageStart:2,pageEnd:2})});
  await app.sweep();await app.sweep();
  const before=calls.filter(v=>v.url.endsWith("/runs")&&v.options.method==="POST").length;
  await assert.rejects(app.image({auth:auth(uid2),data:{
    jobId:started.jobId,pageNumber:2}}),{code:"JOB_NOT_FOUND"});
  const img=await app.image({auth:auth(uid),data:{
    jobId:started.jobId,pageNumber:2}});
  assert.equal(img.byteLength,png.length);
  assert.equal(img.sha256,digest(png));
  assert.equal(calls.filter(v=>v.url.endsWith("/runs")&&v.options.method==="POST").length,before);
});

test("T1: malformed Mimo media type and invalid PNG are rejected without replay",async()=>{
  for(const invalid of ["content-type","magic"]){
    const db=firestore(),calls=[],fallback=upstream(calls);
    const fetchImpl=async(url,opts)=>{
      if(url.endsWith("/artifacts/compile_png?index=0")){
        calls.push({url,options:opts});
        return new Response(invalid==="magic"?Buffer.from("not png"):
          Buffer.from([137,80,78,71,13,10,26,10]),{
          headers:{"content-type":invalid==="content-type"?"application/json":"image/png"}
        });
      }
      const r=await fallback(url,opts);
      if(/\/v1\/runs\/[a-f0-9-]{36}$/.test(url)){
        const data=await r.json();
        data.output.nodes.compile_png.status="completed";
        return json(data);
      }
      return r;
    };
    const app=service(db,fetchImpl);
    const started=await app.start({auth:auth(uid),
      data:request("t1_reject_bad_png_"+invalid.replace("-","_")+"_20261108",
        {pageStart:1,pageEnd:1})});
    await app.sweep();await app.sweep();
    const postCount=calls.filter(v=>v.url.endsWith("/runs")&&v.options.method==="POST").length;
    await assert.rejects(app.image({auth:auth(uid),data:{
      jobId:started.jobId,pageNumber:1}}),{code:"MIMO_INVALID_RESPONSE"});
    assert.equal(calls.filter(v=>v.url.endsWith("/runs")&&v.options.method==="POST").length,postCount);
  }
});

test("native PDF shares one dollar across revisions, schedules one private import and preserves its receipt",async()=>{
  const db=firestore(),calls=[],fallback=upstream(calls),sent=[];
  const remote={id:runId(51),artifact_id:ART,document_pages:3,page_count:3,status:"completed",
    workflow_id:"c_mw5e6wmr_wma1bg",version:3,per_page_usd:1,quality_retries:0,
    pages:[1,2,3].map(n=>({page_number:n,status:"completed",run_id:runId(n),revision:1}))};
  const fetchImpl=async(url,opts)=>{
    if(url.endsWith("/v1/capabilities"))return json({run_api:{document_jobs_enabled:true}});
    if(url.endsWith("/v1/document-jobs")){sent.push(JSON.parse(opts.body));return json(remote);}
    if(url.endsWith("/v1/document-jobs/"+remote.id))return json(remote);
    return fallback(url,opts);
  };
  const app=createBatchService({db,projectKey:secret,fetchImpl,autoDraft:true});
  const started=await app.start({auth:auth(uid),data:request(undefined,{perPageUsd:undefined})});
  assert.equal(sent.length,1);
  assert.equal(sent[0].quality_retries,0);
  assert.equal(sent[0].per_page_usd,1);
  assert.equal(started.perPageUsd,1);
  assert.equal(sent[0].version,3);
  assert.equal(started.draftStatus,"pending");
  const saved=db.records.get("mimoBatchJobs/"+started.jobId);
  assert.equal(saved.pages.length,3);
  const {advanceDraft}=await import("../src/mimo/private-draft.js");
  db.getAll=async(...refs)=>Promise.all(refs.map(ref=>ref.get()));
  const callsById=new Map(),actions=[];
  const deps={db,batch:app,storage:{file:path=>({save:async raw=>assert.match(raw.toString(),/quiztitle/)})},
    account:async id=>({uid:id,emailVerified:true}),
    dispatch:async(actor,req)=>{
      assert.equal(actor.uid,uid);
      if(req.requestId&&callsById.has(req.requestId))return callsById.get(req.requestId);
      actions.push(req.action);
      let data={};
      if(req.action==="createAssetUpload"){
        db.records.set("assets/ast_source",{ownerId:uid,kind:"source",status:"awaiting_upload"});
        data={assetId:"ast_source",stagingPath:"temporary"};
      }else if(req.action==="finalizeAssetUpload")db.records.get("assets/ast_source").status="processing";
      else if(req.action==="createImportJob"){
        assert.equal(req.bankOnly,false);assert.equal(req.itemCount,3);assert.equal(req.background,true);
        data={jobId:"import_1"};
      }else if(req.action==="stageImportBatch"){
        assert.equal(req.records.length,3);
        for(const r of req.records)assert.equal(r.metadata.bankVisibility,"private");
      }else if(req.action==="getJob")data={status:"succeeded",result:{quizId:"cloud-123"}};
      else assert.equal(req.action,"sealImportJob");
      if(req.requestId)callsById.set(req.requestId,{data});
      return {data};
    }};
  assert.equal((await advanceDraft(saved,deps)).draftStatus,"source");
  const waits=[];
  const queued=await advanceDraft(saved,{...deps,waitForSource:async ms=>{
    waits.push(ms);
    db.records.get("assets/ast_source").status="ready";
  }});
  assert.deepEqual(waits,[500]);
  assert.equal(queued.importJobId,"import_1");
  assert.deepEqual(await advanceDraft(saved,deps),queued);
  assert.equal(actions.filter(x=>x==="createImportJob").length,1);
  const result=await advanceDraft({...saved,...queued},deps);
  assert.deepEqual(result,{draftStatus:"ready",quizId:"cloud-123"});
  await assert.rejects(advanceDraft({...saved,uid:uid2},deps));
  await assert.rejects(advanceDraft({...saved,target:"bank"},deps));
  await assert.rejects(advanceDraft(saved,{...deps,account:async()=>({uid,emailVerified:false})}));
  assert.equal(sent.length,1);
});

function nativeFixture(){
  const db=firestore(),calls=[],fallback=upstream(calls),retries=[],reads=[];
  const remote={id:runId(51),artifact_id:ART,document_pages:3,page_count:3,status:"attention",
    workflow_id:"c_mw5e6wmr_wma1bg",version:3,per_page_usd:0.066666,quality_retries:0,
    pages:[1,2,3].map(n=>({page_number:n,status:n===2?"failed":"completed",run_id:runId(n),revision:1}))};
  const fetchImpl=async(url,opts)=>{
    if(url.endsWith("/v1/capabilities"))return json({run_api:{document_jobs_enabled:true}});
    if(url.endsWith("/v1/document-jobs")||url.endsWith("/v1/document-jobs/"+remote.id))return json(remote);
    if(url.endsWith("/retry")){
      retries.push({path:url.split(remote.id).at(-1),body:JSON.parse(opts.body)});
      if(JSON.parse(opts.body).use_document_budget)remote.per_page_usd=1;
      remote.pages[2]={page_number:3,status:"queued",run_id:null,revision:2};
      return json({});
    }
    const page=remote.pages.find(p=>p.status==="failed"&&url.endsWith("/runs/"+p.run_id));
    if(page){
      reads.push(page.page_number);
      return json({id:page.run_id,status:"failed",output:{node_id:"tikz_source",
        error_code:page.page_number===2?"provider_timeout_outcome_unknown":"execution_internal_error",
        reason:"sensitive upstream diagnostic",headers:{authorization:secret}}});
    }
    return fallback(url,opts);
  };
  const app=createBatchService({db,projectKey:secret,fetchImpl,autoDraft:true});
  return {app,db,remote,retries,reads,start:()=>app.start({auth:auth(uid),data:request()})};
}

test("uncertain TikZ charge preserves accepted pages, stops polling and blocks both retry APIs",async()=>{
  const {db,app,start,reads,retries}=nativeFixture();
  const job=await start(),jobId=job.jobId,ref="mimoBatchJobs/"+jobId;
  assert.equal(job.completed,2);
  assert.equal(job.draftStatus,null);
  assert.equal(job.state,"attention");
  assert.equal(job.pages[1].stage,"tikz_source");
  assert.equal(job.pages[1].diagnosticCode,"provider_timeout_outcome_unknown");
  assert.equal(job.pages[1].retryBlocked,true);
  assert.equal(db.records.get(ref).needsAttentionPolling,false);
  assert.doesNotMatch(JSON.stringify(db.records.get(ref)),/sensitive upstream|server_only_project_key/);
  const result=await app.retryDocument({auth:auth(uid),data:{jobId}});
  assert.equal(result.retryCount,0);
  assert.deepEqual(reads,[2]);
  // Simulate a pre-upgrade page record without any cached diagnostics.
  delete db.records.get(ref).pages[1].retryBlocked;
  await assert.rejects(app.retryPage({auth:auth(uid),data:{jobId,pageNumber:2,expectedAttempt:1}}),{code:"JOB_NOT_READY"});
  assert.deepEqual(reads,[2,2]);
  assert.deepEqual(retries,[]);
});

test("repair only resubmits the confirmed failed page, using its expected revision",async()=>{
  const {app,remote,start,retries}=nativeFixture();
  remote.pages[2].status="failed";
  const {jobId}=await start();
  const result=await app.retryDocument({auth:auth(uid),data:{jobId}});
  assert.equal(result.retryCount,1);
  assert.equal(result.completed,1);
  assert.equal(result.pages[1].retryBlocked,true);
  assert.equal(result.pages[2].attempt,2);
  assert.equal(result.pages[2].diagnosticCode,undefined);
  assert.deepEqual(retries,[{path:"/pages/3/retry",body:{expected_revision:1}}]);
});

test("incomplete or mismatched native responses never schedule an automatic draft",async()=>{
  for(const change of [r=>{r.pages.splice(1,1);r.page_count=2;},r=>{r.pages[1].page_number=1;},
      r=>{r.per_page_usd=0.5;},r=>{r.quality_retries=1;},r=>{r.version=1;},r=>{r.document_pages=4;}]){
    const {start,remote,app}=nativeFixture();
    change(remote);
    const job=await start();
    assert.equal(job.draftStatus,null);
    assert.equal(job.completed,0);
    await assert.rejects(app.reconcile({auth:auth(uid),data:{jobId:job.jobId}}),{code:"MIMO_INVALID_RESPONSE"});
  }
});

test("five pinned page outputs arrive in one read and stale revisions never enter review",async()=>{
  const {createExtractionTransport}=await import("../src/mimo/extraction.js");
  const job=runId(50);
  const pages=Array.from({length:5},(_,i)=>({page_number:i+1,revision:1,run_id:runId(i+1)}));
  let calls=0,stale=false;
  const mimo=createExtractionTransport(secret,async(url,opts)=>{
    assert.equal(opts.method,"GET");
    assert.deepEqual(new URL(url).searchParams.getAll("pages"),["1","2","3","4","5"]);
    calls++;
    return json({schema:"mimo.document.outputs.v1",job_id:job,
      pages:pages.map(p=>({...p,id:p.run_id,status:"completed",revision:stale?2:1,output:{}}))});
  });
  assert.equal((await mimo.pageOutputs(job,pages)).size,5);
  assert.equal(calls,1);
  stale=true;
  await assert.rejects(mimo.pageOutputs(job,pages),{code:"MIMO_INVALID_RESPONSE"});
});

test("non-contiguous selection uses original positions, excludes intervening pages and rejects excess",async()=>{
  const calls=[],app=service(firestore(),upstream(calls));
  const create=pages=>app.start({auth:auth(uid),data:request("request_batch_selection_"+pages.join("_"),{pages})});
  const job=await create([3,1]);
  for(let i=0;i<8;i++)await app.sweep();
  const state=await app.status({auth:auth(uid),data:{jobId:job.jobId}});
  assert.deepEqual(state.pages.map(p=>p.number),[1,3]);
  assert.equal(state.completed,2);
  for(const pages of [[1,4],[2,2],[101],[]])await assert.rejects(create(pages),{code:"INVALID_PAGE_NUMBER"});
  assert.equal(calls.filter(c=>c.url.endsWith("/runs")).length,2);
});

test("manual retry upgrades only the historical automatic split and keeps completed pages",async()=>{
  const {db,app,remote,start,retries}=nativeFixture();
  remote.pages[2].status="failed";
  const {jobId}=await start();
  Object.assign(db.records.get("mimoBatchJobs/"+jobId),{perPageUsd:0.30,nativePageLimit:0.066666});
  const result=await app.retryDocument({auth:auth(uid),data:{jobId}});
  assert.equal(result.completed,1);
  assert.equal(result.perPageUsd,1);
  assert.deepEqual(retries,[{path:"/pages/3/retry",body:{expected_revision:1,use_document_budget:true}}]);
});


test("native split PDF recovers choices-only quality failure and binds option figures in order",async()=>{
  const {convertPages}=await import("../src/mimo/private-draft.js");
  const db=firestore(),fallback=upstream(),receipts=[];
  const remote={id:runId(51),artifact_id:ART,document_pages:2,page_count:2,status:"attention",
    workflow_id:"c_mw5e6wmr_wma1bg",version:3,per_page_usd:1,quality_retries:0,
    pages:[1,2].map(n=>({page_number:n,status:"quality_failed",run_id:runId(n),revision:1}))};
  const left=extracted(6),right=extracted(7);
  Object.assign(left.questions[0],{question_type:"multiple_choice",continuation:"continues_next_page"});
  const opts=[{label:"A",latex:"1"},{label:"B",latex:"2"}];
  right.questions.unshift({...left.questions[0],printed_number:"u1",continuation:"continued_from_previous_page",
    options:opts,statement_latex:""});
  Object.assign(right.questions[1],{question_type:"multiple_choice",answer:"B",has_figure:true,
    figure_description:"Two graphs",options:opts.map((o,i)=>({...o,latex:"\\includegraphics{fig-q2-"+(i+1)+".png}"}))});
  const fetchImpl=async(url,opts)=>{
    if(url.endsWith("/ingest"))return json({page_count:2});
    if(url.endsWith("/v1/capabilities"))return json({run_api:{document_jobs_enabled:true}});
    if(url.endsWith("/v1/document-jobs")||url.endsWith("/v1/document-jobs/"+remote.id))return json(remote);
    for(const n of [1,2])if(url.endsWith("/runs/"+runId(n))){
      receipts.push(n);
      const out=JSON.stringify(n===1?left:right);
      return json({id:runId(n),status:"completed",output:{exports:{extracted_page_json:out,
        verified_page_json:out,reconstructed_png:{figures:n===1?[]:[0,1].map(index=>({
          index,question_index:2,alias:"fig-q2-"+(index+1)+".png",status:"completed"}))}}}});
    }
    return fallback(url,opts);
  };
  const app=createBatchService({db,projectKey:secret,fetchImpl,autoDraft:true});
  const started=await app.start({auth:auth(uid),data:request(undefined,{perPageUsd:undefined})});
  assert.equal(started.draftStatus,"pending");
  assert.deepEqual(receipts,[1,2]);
  const rows=await Promise.all([1,2].map(pageNumber=>app.getPage({auth:auth(uid),data:{jobId:started.jobId,pageNumber}})));
  const bind=async(n,f)=>"asset_"+n+"_"+f.index;
  const draft=await convertPages(rows,"Check",bind);
  assert.deepEqual(draft.items.map(x=>x.printed_number),["6","7"]);
  assert.equal(draft.items[0].content.answerMode,"manual");
  assert.equal(draft.items[0].content.type,"choice");
  assert.equal(draft.items[0].content.options[0].textLatex,"1");
  assert.doesNotMatch(draft.items[0].content.statementLatex,/A\) 1/);
  assert.equal(draft.items[1].content.questionAssetBindings["fig-q2-2.png"],"asset_2_1");
  assert.equal(rows[1].page.questions.length,2);
  rows[1].page.source.document_id="another";
  await assert.rejects(convertPages(rows,"Check",bind),{review:true});
});

test("figure-only continuation retains right-page image owner and rejects ambiguous joins",async()=>{
  const {convertPages}=await import("../src/mimo/private-draft.js");
  const rows=[1,2].map(n=>({page:{...extracted(21),source:{document_id:"doc",source_artifact_id:"pdf",
    page_artifact_id:null,page_number:n,page_count:2,sha256:"b".repeat(64)}}}));
  Object.assign(rows[0].page.questions[0],{continuation:"continues_next_page",statement_latex:"Angle A is"});
  const next=rows[1].page.questions[0];
  Object.assign(next,{has_figure:true,figure_description:"star",statement_latex:"\\includegraphics{fig-q1-1.png}",
    question_type:"multiple_choice",options:[{label:"A",latex:"30"},{label:"B",latex:"40"}],answer:"B"});
  rows[1].figures=[{alias:"fig-q1-1.png",question_index:1,index:0,status:"completed"}];
  const bind=async(n,f)=>"asset_"+n+"_"+f.index;
  const result=await convertPages(rows,"Angles",bind);
  assert.equal(result.items.length,1);
  assert.match(result.items[0].content.statementLatex,/Angle A is/);
  assert.equal(result.items[0].content.questionAssetBindings["fig-q1-1.png"],"asset_2_0");
  next.printed_number="22";
  await assert.rejects(convertPages(rows,"Angles",bind),{review:true});
  next.printed_number="21";next.statement_latex="An independent question.";
  await assert.rejects(convertPages(rows,"Angles",bind),{review:true});
});

test("joined document with missing answer preserves choices for private manual grading",async()=>{
  const {convertPages}=await import("../src/mimo/private-draft.js");
  const page={...extracted(6),source:{document_id:"doc",source_artifact_id:"pdf",
    page_artifact_id:null,page_number:2,page_count:2,sha256:"b".repeat(64)}};
  Object.assign(page.questions[0],{question_type:"multiple_choice",options:[{label:"A",latex:"1"},{label:"B",latex:"2"}]});
  const draft=await convertPages([{page}],"Check",async()=>{}, {allowManual:true});
  assert.equal(draft.items[0].content.answerMode,"manual");
  assert.equal(draft.items[0].content.statementLatex,page.questions[0].statement_latex);
  assert.deepEqual(draft.items[0].content.options.map(o=>o.textLatex),["1","2"]);
  assert.equal(draft.items[0].grading.correctOptionId,null);
  assert.match(draft.qualityIssues[0].reason,/manual grading/);
  assert.equal(page.questions[0].answer,null);
});

test("quiz status and history use the owned import receipt without reading extracted pages",async()=>{
  const db=firestore(),jobId="b".repeat(64),service=createBatchService({db,projectKey:secret});
  const parent={uid,jobId,target:"quiz",state:"ready_review",autoDraft:true,draftStatus:"saving",
    importJobId:"import_1",createdAt:new Date().toISOString(),pages:[{number:1,state:"completed"}]};
  db.records.set("mimoBatchJobs/"+jobId,parent);
  const read=()=>service.status({auth:auth(uid),data:{jobId}});
  const receipt={kind:"import",requestedBy:uid2,status:"succeeded",result:{quizId:"private"},input:{background:true}};
  db.records.set("jobs/import_1",receipt);
  db.getAll=async(...refs)=>{
    assert.deepEqual(refs.map(r=>r.path),["jobs/import_1"]);
    return Promise.all(refs.map(r=>r.get()));
  };
  assert.equal((await read()).quizId,null);
  receipt.requestedBy=uid;
  assert.equal((await read()).quizId,"private");
  assert.equal((await service.list({auth:auth(uid),data:{}})).jobs[0].draftStatus,"ready");
  receipt.status="failed";
  assert.equal((await read()).draftStatus,"import_failed");
  receipt.status="running";receipt.progress={processed:3,total:6};
  receipt.updatedAt={toMillis:()=>Date.now()-300000};
  const pending=await read();
  assert.equal(pending.draftDelayed,true);
  assert.deepEqual(pending.importProgress,receipt.progress);
  assert.equal(parent.draftStatus,"saving");
});

test("resume only requeues an owned, blocked auto-draft without a sealed import",async()=>{
  const {createAiHub}=await import("../src/mimo/ai-hub.js");
  const db=firestore(),jobId="c".repeat(64),key="mimoBatchJobs/"+jobId;
  const row={uid,jobId,target:"quiz",state:"ready_review",autoDraft:true,draftStatus:"blocked",draftErrors:5};
  const hub=createAiHub({db,projectKey:secret});
  const resume=who=>hub({auth:auth(who),data:{action:"draft.resume",jobId}});
  for(const invalid of [{draftLease:"reserved"},{importJobId:"import_1"},{quizId:"q1"},{draftStatus:"review"},{removed:true}]){
    db.records.set(key,{...row,...invalid});
    await assert.rejects(resume(uid));
  }
  db.records.set(key,row);
  await assert.rejects(resume(uid2));
  await resume(uid);
  assert.equal(db.records.get(key).draftStatus,"pending");
  assert.equal(db.records.get(key).draftErrors,0);
  await assert.rejects(resume(uid));
});

test("flat A–E options become selectable choices and bind only a verified matching label",async()=>{
  const {convertPages}=await import("../src/mimo/private-draft.js");
  const {gradeSnapshotAnswer}=await import("../shared/grading.js");
  const {buildApprovedImportRecords}=await import("../shared/ai-reviewed-import-core.js");
  const page={...extracted(3),source:{document_id:"doc",source_artifact_id:"pdf",
    page_artifact_id:null,page_number:1,page_count:1,sha256:"b".repeat(64)}};
  const prompt="Select a value.\nA) $1$ B) $2$ C) $3$ D) $4$ E) $5$";
  page.questions[0].statement_latex=prompt;
  for(const keyed of [false,true]){
    const draft=await convertPages([{page,answerKey:keyed?{"3":"D"}:{}}],"Choices",async()=>{},{allowManual:true});
    const [record]=buildApprovedImportRecords(draft);
    assert.equal(record.content.type,"choice");
    assert.equal(record.content.statementLatex,"Select a value.");
    assert.deepEqual(record.content.options.map(o=>o.textLatex),["$1$","$2$","$3$","$4$","$5$"]);
    assert.equal(record.grading.correctOptionId,keyed?"o4":null);
    const item={...record.content,points:3};
    assert.equal(gradeSnapshotAnswer(item,record.grading,"o4").status,keyed?"correct":"pending");
    assert.equal(gradeSnapshotAnswer(item,record.grading,"o1").status,keyed?"incorrect":"pending");
    if(!keyed)assert.equal(gradeSnapshotAnswer(item,record.grading,"o1",2).awarded,2);
    assert.equal(page.questions[0].statement_latex,prompt);
  }
});
