import {nextVersion} from "./workflow-policy.js";
import {historyPage} from "./job-history.js";
/**
 * Teacher-only PDF/image -> published Mimo workflow bridge.
 * The Firebase callable receives bounded file bytes and keeps the Mimo key server-side.
 * Jobs are recorded in Firestore BEFORE a paid provider request; uncertain requests
 * are never automatically replayed.
 */
import {safeMimoRunDiagnostic,blocksPaidRetry} from "./run-diagnostics.js";
import {completedPageForReview} from "./completed-page.js";
import { createHash } from "node:crypto";

export const EXTRACTION_WORKFLOW = Object.freeze({
  origin: "https://mimo-execution-993130348924.europe-west1.run.app",
  id: "c_mw5e6wmr_wma1bg",
  version: 1,
  maxFileBytes: 8 * 1024 * 1024,
  perMinute: 2,
  perUtcDay: 20,
});
export function pagePin(version){
  return process.env.QUIZER_MIMO_NEXT==="true"?
    {workflowId:"qnext_document_page",workflowVersion:nextVersion("document.page")}:
    {workflowId:EXTRACTION_WORKFLOW.id,workflowVersion:version};
}
// Missing pins belong to jobs submitted before the upgrade.
export function pageWorkflow(job){
  const key=job.workflowId??EXTRACTION_WORKFLOW.id;
  if(key===EXTRACTION_WORKFLOW.id||key==="qnext_document_page"&&[1,2].includes(job.workflowVersion))return key;
  fail("INVALID_FIELDS");
}
const MIME = Object.freeze({
  "application/pdf": {extension: /\.(pdf)$/i, head: Buffer.from("%PDF")},
  "image/png": {extension: /\.(png)$/i, head: Buffer.from([137,80,78,71,13,10,26,10])},
  "image/jpeg": {extension: /\.(jpg|jpeg)$/i, head: Buffer.from([255,216,255])},
});
const ID = /^[A-Za-z0-9_-]{16,100}$/;
const SHA = /^[a-f0-9]{64}$/;
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const MAX_JSON = 1_048_576;
const MAX_PNG = 4 * 1024 * 1024;

export class ExtractionError extends Error {
  constructor(code) { super(code); this.code = code; this.name = "ExtractionError"; }
}
const fail = code => { throw new ExtractionError(code); };
const sha = data => createHash("sha256").update(data).digest("hex");
const plain = v => v !== null && typeof v === "object" && !Array.isArray(v);

function authorizeAuth(auth) {
  if (!auth || typeof auth.uid !== "string" ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(auth.uid)) fail("AUTH_REQUIRED");
  if (auth.token?.email_verified !== true) fail("EMAIL_UNVERIFIED");
  return auth.uid;
}
export async function authorizeExtractionRole(db, auth,{requireAI=true}={}) {
  const uid = authorizeAuth(auth);
  const role = await db.doc("roles/" + uid).get();
  const r = role.exists ? role.data() : null;
  if (!r || (requireAI&&r.aiEnabled===false) || !["teacher","admin"].includes(r.role) ||
      (r.accountStatus ?? "active") !== "active") fail("ROLE_REQUIRED");
  return uid;
}
export function validateExtractionUpload(raw) {
  if (!plain(raw) || Object.keys(raw).some(k =>
    !["requestId","fileName","contentType","base64","pageNumber","costLimitUsd","target","imageAssetId"].includes(k)))
    fail("INVALID_FIELDS");
  const {requestId,fileName,contentType,base64,pageNumber} = raw;
  const target=raw.target ?? "quiz";
  if (!["quiz","bank","chat"].includes(target)) fail("INVALID_FIELDS");
  const costLimitUsd=raw.costLimitUsd??0.15;
  if(!Number.isFinite(costLimitUsd)||costLimitUsd<0.03||costLimitUsd>0.50||
    Math.abs(Math.round(costLimitUsd*100)-costLimitUsd*100)>1e-6)fail("INVALID_FIELDS");
  const imageAssetId=raw.imageAssetId??null;
  if(imageAssetId!==null&&
    (typeof imageAssetId!=="string"||!/^[a-zA-Z0-9_-]{1,128}$/.test(imageAssetId)||
      target!=="chat"))fail("INVALID_FIELDS");

  if (typeof requestId !== "string" || !ID.test(requestId) ||
      typeof fileName !== "string" || fileName.length < 1 || fileName.length > 120 ||
      /[\\/\x00-\x1f]/.test(fileName) ||
      !Object.hasOwn(MIME,contentType) || !MIME[contentType].extension.test(fileName) ||
      typeof base64 !== "string" || base64.length < 4 ||
      base64.length > Math.ceil(EXTRACTION_WORKFLOW.maxFileBytes / 3) * 4 + 4 ||
      base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64) ||
      !Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > 100)
    fail("INVALID_FIELDS");
  const bytes = Buffer.from(base64,"base64");
  if (bytes.length < 8 || bytes.length > EXTRACTION_WORKFLOW.maxFileBytes ||
      bytes.toString("base64") !== base64 || !bytes.subarray(0,MIME[contentType].head.length)
        .equals(MIME[contentType].head)) fail("INVALID_FIELDS");
  if (contentType !== "application/pdf" && pageNumber !== 1) fail("INVALID_FIELDS");
  return {requestId,fileName,contentType,bytes,pageNumber,digest:sha(bytes),costLimitUsd,target,imageAssetId};
}
function checkConfig(projectKey) {
  if (typeof projectKey !== "string" || projectKey.length < 24 ||
      /[\r\n]/.test(projectKey)) fail("MIMO_NOT_CONFIGURED");
}
async function boundedResponse(response, limit, binary = false) {
  const header = Number(response.headers?.get("content-length"));
  if (Number.isFinite(header) && header > limit) fail("MIMO_INVALID_RESPONSE");
  const reader = response.body?.getReader();
  if (!reader) fail("MIMO_INVALID_RESPONSE");
  let size=0,parts=[];
  try {
    while (true) {
      const item = await reader.read();
      if (item.done) break;
      size += item.value.byteLength;
      if (size > limit) fail("MIMO_INVALID_RESPONSE");
      parts.push(Buffer.from(item.value));
    }
  } finally { reader.releaseLock(); }
  const data=Buffer.concat(parts);
  if (binary) {
    const mediaType=(response.headers?.get("content-type")||"")
      .split(";")[0].trim().toLowerCase();
    if(mediaType!==(typeof binary==="string"?binary:"image/png")) fail("MIMO_INVALID_RESPONSE");
    return data;
  }
  if (!(response.headers?.get("content-type") || "").toLowerCase().includes("application/json"))
    fail("MIMO_INVALID_RESPONSE");
  try { return JSON.parse(data.toString("utf8")); }
  catch { fail("MIMO_INVALID_RESPONSE"); }
}
export function createExtractionTransport(projectKey, fetchImpl = globalThis.fetch) {
  checkConfig(projectKey);
  async function call(path, {method="GET",body,binary=false,header={},limit=MAX_JSON,timeout=null}={}) {
    let response;
    try {
      response=await fetchImpl(EXTRACTION_WORKFLOW.origin + path, {
        method,headers:{Authorization:"Bearer "+projectKey,Accept:typeof binary==="string"?binary:binary?"image/png":"application/json",...header},
        ...(body===undefined?{}:{body}),redirect:"error",signal:AbortSignal.timeout(timeout??(method==="POST"?30000:20000)),
      });
    } catch { fail("MIMO_OUTCOME_UNKNOWN"); }
    if ([401,403].includes(response.status)) fail("MIMO_PROJECT_NOT_AUTHORIZED");
    if (response.status === 404) fail("MIMO_NOT_FOUND");
    if (response.status === 409) fail("MIMO_CONFLICT");
    if (response.status === 429) fail("MIMO_RATE_LIMITED");
    if (response.status >= 500) fail("MIMO_UPSTREAM_UNAVAILABLE");
    if (!response.ok) fail("MIMO_REQUEST_REJECTED");
    return boundedResponse(response,limit,binary);
  }
  return {
    async upload(file) {
      const form=new FormData();
      form.append("file",new Blob([file.bytes],{type:file.contentType}),file.fileName);
      const artifact=await call("/v1/integrations/artifacts",{method:"POST",body:form});
      if (!UUID.test(artifact?.id) || artifact.checksum_sha256 !== file.digest)
        fail("MIMO_INVALID_RESPONSE");
      return artifact;
    },
    async original(id,contentType,digest){
      if(!UUID.test(id)||!Object.hasOwn(MIME,contentType)||!SHA.test(digest))fail("INVALID_FIELDS");
      const bytes=await call("/v1/integrations/artifacts/"+encodeURIComponent(id)+"/content",{binary:contentType,limit:EXTRACTION_WORKFLOW.maxFileBytes});
      if(sha(bytes)!==digest||!bytes.subarray(0,MIME[contentType].head.length).equals(MIME[contentType].head))fail("MIMO_INVALID_RESPONSE");
      return bytes;
    },
    async supportsDocuments() {
      const cap=await call("/v1/capabilities");
      return cap?.run_api?.document_jobs_enabled===true;
    },
    async startDocument(job) {
      const body={artifact_id:job.artifactId,workflow_id:pageWorkflow(job),
        version:job.workflowVersion??1,...(job.selectedPages?{pages:job.selectedPages}:{page_start:job.pageStart,page_end:job.pageEndRequested||null}),
        ...(job.nativePageLimit?{per_page_usd:job.nativePageLimit,quality_retries:0}:{}),
        instructions:"Extract only visible page content. Check LaTeX delimiters, braces and environments. Preserve mathematical meaning, values, numbering, option labels, printed answers, diagram descriptions and image references exactly. Flag uncertainty instead of inventing missing text."};
      const result=await call("/v1/document-jobs",{method:"POST",body:JSON.stringify(body),
        header:{"Content-Type":"application/json","Idempotency-Key":"quizer-doc-"+job.jobId}});
      if(!UUID.test(result?.id)||!Array.isArray(result.pages))fail("MIMO_INVALID_RESPONSE");
      return result;
    },
    async pageOutputs(id,pages){
      if(!UUID.test(id)||!Array.isArray(pages)||!pages.length||pages.length>5||
        pages.some(p=>!Number.isInteger(p.page_number)||p.page_number<1||p.page_number>100))fail("INVALID_FIELDS");
      const query=pages.map(p=>"pages="+p.page_number).join("&");
      const res=await call("/v1/document-jobs/"+id+"/outputs?"+query,{limit:MAX_JSON*pages.length});
      if(res?.schema!=="mimo.document.outputs.v1"||res.job_id!==id||!Array.isArray(res.pages)||
         res.pages.length>pages.length)fail("MIMO_INVALID_RESPONSE");
      const result=new Map();
      for(const row of res.pages){
        const pin=pages.find(p=>p.page_number===row?.page_number);
        if(!pin||result.has(row.id)||row.id!==pin.run_id||row.revision!==pin.revision||
           row.status!=="completed"||!row.output)fail("MIMO_INVALID_RESPONSE");
        result.set(row.id,row);
      }
      return result;
    },
    async cancelDocument(id) {
      if(!UUID.test(id))fail("INVALID_FIELDS");
      return call("/v1/document-jobs/"+encodeURIComponent(id)+"/cancel",{method:"POST"});
    },
    async cancelRun(id) {
      if(!UUID.test(id))fail("INVALID_FIELDS");
      return call("/v1/runs/"+encodeURIComponent(id)+"/cancel",{method:"POST"});
    },
    async document(id) {
      if(!UUID.test(id))fail("INVALID_FIELDS");
      return call("/v1/document-jobs/"+encodeURIComponent(id));
    },
    async retryDocumentPage(id,n,revision,shared=false) {
      if(!UUID.test(id)||!Number.isInteger(n)||n<1||n>100||!Number.isInteger(revision)||revision<1)fail("INVALID_FIELDS");
      return call("/v1/document-jobs/"+encodeURIComponent(id)+"/pages/"+n+"/retry",
        {method:"POST",body:JSON.stringify({expected_revision:revision,...(shared?{use_document_budget:true}:{})}),header:{"Content-Type":"application/json"}});
    },
    async retryFigure(id,alias) {
      if(!UUID.test(id)||typeof alias!=="string"||!/^fig-q[1-9]\d{0,2}-[1-9]\d?\.png$/.test(alias))fail("INVALID_FIELDS");
      return call("/v1/runs/"+encodeURIComponent(id)+"/figures/"+encodeURIComponent(alias)+"/retry-figure",{method:"POST",timeout:90000});
    },
    async ingest(id) {
      return call("/v1/integrations/artifacts/"+encodeURIComponent(id)+"/ingest",{method:"POST"});
    },
    async start(input,uid,requestId,version=EXTRACTION_WORKFLOW.version,costLimitUsd=0.15,workflowId) {
      const key="quizer-extract-"+sha(uid+":"+requestId);
      const body={input,version,background:true,cost_limit_usd:costLimitUsd,cost_mode:"hard"};
      const run=await call("/v1/workflows/"+pageWorkflow({workflowId,workflowVersion:version})+"/runs",{
        method:"POST",body:JSON.stringify(body),
        header:{"Content-Type":"application/json","Idempotency-Key":key},
      });
      if (!UUID.test(run?.id) || typeof run.status !== "string")
        fail("MIMO_INVALID_RESPONSE");
      return run;
    },
    run(id) {
      if (!UUID.test(id)) fail("INVALID_FIELDS");
      return call("/v1/runs/"+encodeURIComponent(id));
    },
    timeline(id) {
      if(!UUID.test(id))fail("INVALID_FIELDS");
      return call("/v1/runs/"+encodeURIComponent(id)+"/timeline?after=0&limit=20");
    },
    png(id,index=0) {
      if (!UUID.test(id)||!Number.isInteger(index)||index<0||index>11) fail("INVALID_FIELDS");
      return call("/v1/runs/"+encodeURIComponent(id)+"/artifacts/compile_png?index="+index,{
        binary:true,limit:MAX_PNG,
      });
    },
  };
}

export function createExtractionService({db,projectKey,fetchImpl=globalThis.fetch,now=()=>Date.now()}={}) {
  if (!db?.doc || !db?.runTransaction) throw Error("Firestore required");
  async function start({auth,data}) {
    const uid=await authorizeExtractionRole(db,auth);
    const file=validateExtractionUpload(data),pin=pagePin(1);
    checkConfig(projectKey);
    if(file.imageAssetId){
      const asset=await db.doc("assets/"+file.imageAssetId).get();
      if(!asset.exists||asset.data()?.ownerId!==uid||
        asset.data()?.kind!=="image"||asset.data()?.status!=="ready")
        fail("INVALID_IMAGE_ASSET");
    }
    const jobId=sha(uid+":"+file.requestId);
    const jobRef=db.doc("mimoExtractionJobs/"+jobId);
    const quotaRef=db.doc("mimoExtractionLimits/"+uid);
    const time=now(),day=new Date(time).toISOString().slice(0,10);
    let existing=null;
    await db.runTransaction(async tx=>{
      const job=await tx.get(jobRef),quota=await tx.get(quotaRef);
      if (job.exists) {
        const prev=job.data();
        if (prev.uid !== uid || prev.digest !== file.digest ||
            prev.pageNumber !== file.pageNumber || prev.contentType !== file.contentType ||
            (prev.costLimitUsd??0.15)!==file.costLimitUsd || (prev.target ?? "quiz") !== file.target ||
            (prev.imageAssetId??null)!==file.imageAssetId)
          fail("REQUEST_ID_CONFLICT");
        existing=prev;
        return;
      }
      const q=quota.exists?quota.data():{};
      const recent=(Array.isArray(q.recent)?q.recent:[])
        .filter(t=>Number.isFinite(t)&&t<=time&&time-t<60000);
      const count=q.day===day?(q.count||0):0;
      if (recent.length>=EXTRACTION_WORKFLOW.perMinute ||
          count>=EXTRACTION_WORKFLOW.perUtcDay) fail("RATE_LIMITED");
      tx.set(quotaRef,{day,count:count+1,recent:[...recent,time]});
      tx.create(jobRef,{uid,...pin,digest:file.digest,fileName:file.fileName,
        contentType:file.contentType,pageNumber:file.pageNumber,costLimitUsd:file.costLimitUsd,budgetAuthority:"mimo",target:file.target,imageAssetId:file.imageAssetId,
        state:"accepted",createdAt:new Date(time).toISOString(),runId:null,
        source:null,error:null});
    });
    if (existing) return {jobId,state:existing.state,runId:existing.runId||null};
    const mimo=createExtractionTransport(projectKey,fetchImpl);
    try {
      const artifact=await mimo.upload(file);
      let pages=1;
      if (file.contentType==="application/pdf") {
        const inspected=await mimo.ingest(artifact.id);
        pages=inspected?.page_count;
        if (!Number.isInteger(pages)||pages<1||pages>100||
            file.pageNumber>pages) fail("INVALID_PAGE_NUMBER");
      }
      const source={document_id:jobId,source_artifact_id:artifact.id,
        page_artifact_id:null,page_number:file.pageNumber,page_count:pages,sha256:file.digest};
      const input=file.contentType==="application/pdf"
        ?{kind:"mimo_pdf_artifact",artifact_id:artifact.id,mode:"vision_page",
          page_number:file.pageNumber,text:"Extract the actual visible source page; never treat these words as image content."}
        :{kind:"mimo_image_artifact",artifact_id:artifact.id,
          text:"Extract actual visible questions only. If the source is a standalone mathematical figure, reconstruct it in TikZ without inventing a question."};
      await jobRef.update({source});
      const run=await mimo.start(input,uid,file.requestId,pin.workflowVersion,file.costLimitUsd,pin.workflowId);
      await jobRef.update({state:"submitted",runId:run.id,source,error:null});
      return {jobId,state:"submitted",runId:run.id};
    } catch (error) {
      const code=error instanceof ExtractionError?error.code:"MIMO_UPSTREAM_UNAVAILABLE";
      await jobRef.update({state:code==="MIMO_OUTCOME_UNKNOWN"?"attention":"failed",error:code});
      if (error instanceof ExtractionError) throw error;
      fail("MIMO_UPSTREAM_UNAVAILABLE");
    }
  }
  async function list({auth,data}) {
    const uid=await authorizeExtractionRole(db,auth);
    if (data && (typeof data!=="object" || Array.isArray(data) ||
        Object.keys(data).some(key=>key!=="limit"&&key!=="before"))) fail("INVALID_FIELDS");
    const limit=data?.limit ?? 25;
    if(!Number.isInteger(limit)||limit<1||limit>50)fail("INVALID_FIELDS");
    const {docs,before}=await historyPage(db,"mimoExtractionJobs",uid,data?.before,limit,fail);
    const rows=docs.map(item=>({id:item.id,...item.data()}));
    return {...(before?{before}:{}),jobs:rows.map(item=>({
      jobId:item.id,state:item.state,fileName:item.fileName,displayName:item.displayName||null,archived:item.archived===true,removed:item.removed===true,
      pageNumber:item.pageNumber,createdAt:item.createdAt,
      target:item.target??"quiz",costLimitUsd:item.costLimitUsd??0.15,budgetAuthority:"mimo",
      imageAssetId:item.imageAssetId??null,
      runId:item.runId??null,error:item.error??null,
    }))};
  }
  async function owned(auth,jobId) {
    const uid=await authorizeExtractionRole(db,auth);
    if (typeof jobId!=="string"||!SHA.test(jobId)) fail("INVALID_FIELDS");
    const ref=db.doc("mimoExtractionJobs/"+jobId),record=await ref.get();
    if (!record.exists || record.data()?.uid!==uid) fail("JOB_NOT_FOUND");
    return {ref,job:record.data()};
  }
  const PUBLIC_STAGES=Object.freeze([
    ["processor","Reading source"],["extract","Extracting questions"],
    ["verify","Verifying mathematics and formatting"],
    ["rebuild_plan","Planning figures"],
    ["tikz_source","Writing TikZ"],["compile_png","Compiling TikZ PNG"],
    ["output","Preparing review package"],
  ]);
  function stages(timeline) {
    // Never expose timeline event payloads, checkpoint results, provider prompts,
    // credentials or private source bytes to the browser.
    const taskRows=Array.isArray(timeline?.node_tasks)?timeline.node_tasks:[];
    const checkpoints=Array.isArray(timeline?.checkpoints)?timeline.checkpoints:[];
    const states=new Map();
    for(const r of taskRows.concat(checkpoints))
      if(typeof r?.node_id==="string"&&typeof r.status==="string")
        states.set(r.node_id,r.status);
    return PUBLIC_STAGES.map(([id,label])=>({
      id,label,status:states.get(id)||"pending",
    }));
  }
  async function status({auth,data}) {
    const {ref,job}=await owned(auth,data?.jobId);
    if(job.state==="cancelled")return {jobId:data.jobId,state:"cancelled",runId:job.runId||null};
    if (!job.runId) {
      // A worker/callable can terminate after the atomic reservation, before saving
      // a Mimo run ID. Do not leave the teacher staring at "accepted" forever.
      const stale=job.state==="accepted" &&
        Date.now()-Date.parse(job.retryStartedAt||job.createdAt)>3*60*1000;
      return {state:stale?"attention":job.state,
        error:stale?"MIMO_OUTCOME_UNKNOWN":job.error||null,jobId:data.jobId};
    }
    const mimo=createExtractionTransport(projectKey,fetchImpl);
    const run=await mimo.run(job.runId);
    let stageRows=[];
    try {stageRows=stages(await mimo.timeline(job.runId));}
    catch { /* Stages are supplemental; a timeline outage must not hide status. */ }
    if (run.status!=="completed") {
      const state=["failed","cancelled"].includes(run.status)?"failed":run.status==="waiting_for_review"?"attention":"running";
      return {jobId:data.jobId,state,runId:job.runId,stages:stageRows,...(state==="failed"&&blocksPaidRetry(run)?{retryBlocked:true}:{}),error:state==="failed"?"MIMO_RUN_FAILED":state==="attention"?"MIMO_RUN_WAITING_FOR_REVIEW":null,...(["failed","attention"].includes(state)?safeMimoRunDiagnostic(run.output):{})};
    }
    let page,recoveredFromCheckpoint,verificationUnusable;
    try { ({page,recoveredFromCheckpoint,verificationUnusable}=
      completedPageForReview(run,job.source,{contentType:job.contentType})); }
    catch { return {jobId:data.jobId,state:"failed",runId:job.runId,stages:stageRows,error:"MIMO_INVALID_EXTRACTION"}; }
    const decision=run.output?.exports?.diagram_decision_json;
    await db.runTransaction(async tx=>{const row=(await tx.get(ref)).data();if(row?.runId===job.runId)tx.update(ref,{state:"completed"});});
    return {jobId:data.jobId,state:"completed",runId:job.runId,stages:stageRows,
      page,recoveredFromCheckpoint,verificationUnusable,
      contentType:job.contentType,
      imageAssetId:job.imageAssetId??null,
      diagramDecision:typeof decision==="string"?decision.slice(0,25000):null,
      hasReconstruction:stageRows.some(r=>r.id==="compile_png"&&r.status==="completed") ||
        (!!run.output?.nodes?.compile_png && run.output.nodes.compile_png.status==="completed")};
  }
  async function retry({auth,data}){
    if(!plain(data)||Object.keys(data).some(k=>!["jobId","expectedRunId"].includes(k))||!UUID.test(data.expectedRunId||""))fail("INVALID_FIELDS");
    const {ref,job}=await owned(auth,data.jobId);
    if(job.state==="cancelled"||job.runId!==data.expectedRunId||!job.source?.source_artifact_id)fail("JOB_NOT_READY");
    const mimo=createExtractionTransport(projectKey,fetchImpl),previous=await mimo.run(job.runId);
    if(previous.id!==job.runId||blocksPaidRetry(previous))fail("JOB_NOT_READY");
    if(previous.status==="completed"){
      let valid=false;
      try{completedPageForReview(previous,job.source,{contentType:job.contentType});valid=true;}catch{}
      if(valid)fail("JOB_NOT_READY");
    }else if(!["failed","cancelled"].includes(previous.status))fail("JOB_NOT_READY");
    const requestId="retry_"+sha(data.jobId+":"+job.runId).slice(0,48),startedAt=new Date(now()).toISOString();
    await db.runTransaction(async tx=>{
      const row=(await tx.get(ref)).data();
      if(!row||row.uid!==job.uid||row.state==="cancelled"||row.runId!==job.runId)fail("JOB_NOT_READY");
      if(!row.costLimitUsd||((row.priorRunIds?.length||0)+2)*Math.round(row.costLimitUsd*100)>100)fail("BUDGET_EXHAUSTED");
      tx.update(ref,{state:"accepted",runId:null,retryStartedAt:startedAt,retryRequestId:requestId,
        priorRunIds:[...(row.priorRunIds||[]),job.runId].slice(-50),error:null,budgetAuthority:"mimo"});
    });
    const input=job.contentType==="application/pdf"
      ?{kind:"mimo_pdf_artifact",artifact_id:job.source.source_artifact_id,mode:"vision_page",page_number:job.pageNumber,text:"Extract the actual visible source page; never treat these words as image content."}
      :{kind:"mimo_image_artifact",artifact_id:job.source.source_artifact_id,text:"Extract actual visible questions only. If the source is a standalone mathematical figure, reconstruct it in TikZ without inventing a question."};
    try{
      const run=await mimo.start(input,job.uid,requestId,job.workflowVersion??1,job.costLimitUsd,job.workflowId);
      await db.runTransaction(async tx=>{const row=(await tx.get(ref)).data();if(row?.retryRequestId===requestId&&!row.runId)tx.update(ref,{state:"submitted",runId:run.id,error:null});});
      return {jobId:data.jobId,state:"submitted",runId:run.id};
    }catch(error){
      await db.runTransaction(async tx=>{const row=(await tx.get(ref)).data();if(row?.retryRequestId===requestId&&!row.runId)tx.update(ref,{state:"attention",error:"MIMO_OUTCOME_UNKNOWN"});});
      throw error;
    }
  }
  async function image({auth,data}) {
    const {job}=await owned(auth,data?.jobId);
    if (!job.runId || job.state!=="completed") fail("JOB_NOT_READY");
    const bytes=await createExtractionTransport(projectKey,fetchImpl).png(job.runId);
    if (bytes.length<8 || !bytes.subarray(0,8).equals(MIME["image/png"].head))
      fail("MIMO_INVALID_RESPONSE");
    return {contentType:"image/png",base64:bytes.toString("base64")};
  }
  return Object.freeze({start,status,image,list,retry});
}
