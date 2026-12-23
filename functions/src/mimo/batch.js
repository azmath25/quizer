import {historyPage} from "./job-history.js";
/**
 * Durable whole-document Mimo orchestration.
 * Parent jobs are owner-scoped Firestore records; each page is a separately
 * validated checkpoint. No provider operation executes inside a transaction.
 * An ambiguous dispatch is NEVER silently replayed.
 */
import {createHash, randomUUID} from "node:crypto";
import {safeMimoRunDiagnostic,blocksPaidRetry} from "./run-diagnostics.js";
import {completedPageForReview} from "./completed-page.js";
import {validateExtractedPage,createExtractionReview,decideExtractionQuestion,prepareReviewedExtractionImport} from "../../shared/mimo-extraction.js";
import {
  pagePin,pageWorkflow,ExtractionError,authorizeExtractionRole,
  validateExtractionUpload,createExtractionTransport,
} from "./extraction.js";

const SHA=/^[a-f0-9]{64}$/;
const fail=code=>{throw new ExtractionError(code);};
const hash=value=>createHash("sha256").update(value).digest("hex");
const isObj=x=>x&&typeof x==="object"&&!Array.isArray(x);
const money=x=>typeof x==="number"&&Number.isFinite(x)&&x>=0&&
  Math.abs(x*100-Math.round(x*100))<0.000001;
const states=new Set(["queued","claiming","submitted","completed","attention"]);
const PUBLIC_STAGE_IDS=Object.freeze([
  "processor","extract","verify","rebuild_plan","tikz_source","compile_png","output"
]);
const STAGE_STATUSES=new Set(["queued","pending","running","completed","skipped","failed"]);
export function publicBatchStage(timeline) {
  const rows=[...(Array.isArray(timeline?.node_tasks)?timeline.node_tasks:[]),
    ...(Array.isArray(timeline?.checkpoints)?timeline.checkpoints:[])];
  const states=new Map();
  for(const row of rows){
    if(PUBLIC_STAGE_IDS.includes(row?.node_id)&&
      STAGE_STATUSES.has(row?.status))states.set(row.node_id,row.status);
  }
  // The highest begun stage is more useful than the last arbitrary task row.
  for(let i=PUBLIC_STAGE_IDS.length-1;i>=0;i--){
    const id=PUBLIC_STAGE_IDS[i],status=states.get(id);
    if(status&&status!=="pending"&&status!=="queued")
      return {id,status};
  }
  return {id:"processor",status:"pending"};
}

const pageId=(jobId,n)=>hash(jobId+":"+n);

function validateBatch(data,legacyPages){
  if(!isObj(data)||Object.keys(data).some(k=>![
    "requestId","fileName","contentType","base64","target","pageStart",
    "pageEnd","pages","perPageUsd","totalUsd"
  ].includes(k)))fail("INVALID_FIELDS");
  const target=data.target??"quiz";
  if(!["quiz","bank"].includes(target))fail("INVALID_FIELDS");
  const totalUsd=data.totalUsd??1;
  const nativePdf=!legacyPages&&data.contentType==="application/pdf";
  const perPageUsd=data.perPageUsd??(nativePdf?totalUsd:0.30);
  if(!money(totalUsd)||!money(perPageUsd)||totalUsd>1||perPageUsd<0.03||
     (!nativePdf&&perPageUsd>0.50)||perPageUsd>totalUsd)fail("INVALID_FIELDS");
  const start=data.pageStart??1,end=data.pageEnd??0;
  if(!Number.isInteger(start)||start<1||start>100||
    !Number.isInteger(end)||end<0||end>100||(end!==0&&end<start))
    fail("INVALID_FIELDS");
  const selected=data.pages??null;
  if(selected!==null&&(!Array.isArray(selected)||!selected.length||selected.length>100||selected.some(n=>!Number.isInteger(n)||n<1||n>100)||new Set(selected).size!==selected.length||start!==1||end!==0))fail("INVALID_PAGE_NUMBER");
  const file=validateExtractionUpload({
    requestId:data.requestId,fileName:data.fileName,
    contentType:data.contentType,base64:data.base64,pageNumber:1,
  });
  if(file.contentType!=="application/pdf"&&(start!==1||![0,1].includes(end)||(selected!==null&&(selected.length!==1||selected[0]!==1))))
    fail("INVALID_FIELDS");
  return {...file,target,start,end,selected:selected===null?null:[...selected].sort((a,b)=>a-b),totalUsd,perPageUsd};
}

// A v2 manifest links each independently compiled PNG to a single question
// and alias. Never guess an association from the legacy composite PNG.
function figureManifest(run,page){
  const rows=run?.output?.exports?.reconstructed_png?.figures;
  if(!Array.isArray(rows)||rows.length>12)return null;
  const result=[],seen=new Set(),indices=new Set();
  for(const row of rows){
    if(!row||!Number.isInteger(row.question_index)||row.question_index<1||
       row.question_index>page.questions.length||
       typeof row.alias!=="string"||!new RegExp("^fig-q"+row.question_index+"-[1-9][0-9]?\\.png$").test(row.alias))continue;
    const q=page.questions[row.question_index-1];
    if(!q.has_figure)continue;
    const aliases=[...[q.statement_latex,...q.options.map(o=>o.latex)].join("\n").matchAll(/\\includegraphics(?:\[[^\]]*\])?\s*\{([^}]+)\}/g)].map(m=>m[1].trim());
    if(!aliases.includes(row.alias)&&!(aliases.length===0&&row.alias==="fig-q"+row.question_index+"-1.png"))continue;
    if(seen.has(row.alias))continue;
    seen.add(row.alias);
    if(row.status==="completed"&&Number.isInteger(row.index)&&row.index>=0&&row.index<12&&!indices.has(row.index)){
      indices.add(row.index);result.push({question_index:row.question_index,alias:row.alias,status:"completed",index:row.index});
    }else result.push({question_index:row.question_index,alias:row.alias,status:"failed"});
  }
  return result;
}
const pageSource=(job,n)=>({
  document_id:job.jobId,source_artifact_id:job.artifactId,
  page_artifact_id:null,page_number:n,page_count:job.documentPages,
  sha256:job.digest,
});
const sourceInput=(job,n)=>job.contentType==="application/pdf"
  ?{kind:"mimo_pdf_artifact",artifact_id:job.artifactId,mode:"vision_page",
    page_number:n,text:"Extract only the visible PDF page. Retain printed question numbers and all diagram descriptions."}
  :{kind:"mimo_image_artifact",artifact_id:job.artifactId,
    text:"Extract actual visible questions only. If the source is a standalone mathematical figure, reconstruct it in TikZ without inventing a question."};

export function createBatchService({
  db,projectKey,fetchImpl=globalThis.fetch,now=()=>Date.now(),legacyPages=false,autoDraft=false,
}={}){
  if(!db?.doc||!db?.runTransaction||!db?.collection)
    throw Error("Firestore database required");
  const transport=()=>createExtractionTransport(projectKey,fetchImpl);
  const parentRef=id=>db.doc("mimoBatchJobs/"+id);
  const recordRef=(id,n)=>db.doc("mimoBatchPages/"+pageId(id,n));
  const time=()=>new Date(now()).toISOString();

  async function start({auth,data}){
    const uid=await authorizeExtractionRole(db,auth);
    const file=validateBatch(data,legacyPages);
    const jobId=hash(uid+":"+file.requestId);
    const ref=parentRef(jobId),quota=db.doc("mimoBatchLimits/"+uid);
    const timestamp=now(),day=new Date(timestamp).toISOString().slice(0,10);
    let existing=null;
    await db.runTransaction(async tx=>{
      const job=await tx.get(ref),limits=await tx.get(quota);
      if(job.exists){
        existing=job.data();
        if(existing.uid!==uid||existing.digest!==file.digest||
           existing.target!==file.target||
           (existing.totalUsd!=null&&existing.totalUsd!==file.totalUsd)||
           (existing.perPageUsd!=null&&existing.perPageUsd!==file.perPageUsd&&
             !(data.perPageUsd==null&&existing.perPageUsd===0.30&&existing.nativePageLimit!=null))||
           existing.pageStart!==file.start||existing.pageEndRequested!==file.end||JSON.stringify(existing.selectedPages??null)!==JSON.stringify(file.selected))
          fail("REQUEST_ID_CONFLICT");
        return;
      }
      const previous=limits.exists?limits.data():{};
      const recent=(Array.isArray(previous.recent)?previous.recent:[])
        .filter(n=>Number.isFinite(n)&&timestamp-n<60000&&n<=timestamp);
      const count=previous.day===day?previous.count||0:0;
      if(recent.length>=2||count>=5)fail("RATE_LIMITED");
      tx.set(quota,{day,count:count+1,recent:[...recent,timestamp]});
      tx.create(ref,{
        jobId,uid,requestId:file.requestId,digest:file.digest,
        fileName:file.fileName,contentType:file.contentType,
        ...(legacyPages?{workflowVersion:1}:pagePin(3)),totalUsd:file.totalUsd,perPageUsd:file.perPageUsd,reservedUsd:0,
        autoDraft:autoDraft&&file.target==="quiz",target:file.target,budgetAuthority:"mimo",pageStart:file.start,pageEndRequested:file.end,selectedPages:file.selected,
        createdAt:new Date(timestamp).toISOString(),updatedAt:time(),
        state:"accepted",error:null,artifactId:null,documentPages:0,pages:[],
        needsAttentionPolling:false,
      });
    });
    if(existing)return summarize(existing);
    // Upload the source exactly once. If the response is uncertain we halt
    // instead of repeating a potentially billable operation.
    const mimo=transport();
    try{
      const native=!legacyPages&&file.contentType==="application/pdf"&&await mimo.supportsDocuments();
      if(!legacyPages&&file.contentType==="application/pdf"&&!native)fail("MIMO_UPSTREAM_UNAVAILABLE");
      const artifact=await mimo.upload(file);
      if(native){
        // Persist the complete deterministic intent before sending. Recovery
        // uses the same parent idempotency key, never the legacy page loop.
        const total=(await mimo.ingest(artifact.id)).page_count;
        const count=file.selected?.length??((file.end||total)-file.start+1);
        if(!Number.isInteger(total)||total<1||total>100||count<1||file.end>total||(file.selected?.some(n=>n>total)))fail("INVALID_PAGE_NUMBER");
        // Mimo reserves against one $1 document ledger across pages and retries.
        // Only smaller custom totals need a fallback until Mimo accepts a lower shared cap.
        const nativePageLimit=file.totalUsd===1?file.perPageUsd:
          Math.min(file.perPageUsd,Math.floor(file.totalUsd*1e6/(5*count))/1e6);
        const patch={nativePageLimit,documentPages:total,artifactId:artifact.id,orchestrator:"mimo",state:"running",error:null,updatedAt:time()};
        await ref.update(patch);
        const saved={...(await ref.get()).data(),...patch};
        try{await syncNative(saved);}catch{/* Durable intent will be reconciled by the next sweep. */}
        return summarize((await ref.get()).data());
      }
      const ingest=file.contentType==="application/pdf"
        ?await mimo.ingest(artifact.id):{page_count:1};
      const total=ingest?.page_count;
      if(!Number.isInteger(total)||total<1||total>100)fail("INVALID_PAGE_NUMBER");
      const upper=file.end===0?total:file.end;
      if(upper>total||file.start>upper||file.selected?.some(n=>n>total))fail("INVALID_PAGE_NUMBER");
      const pages=(file.selected??Array.from({length:upper-file.start+1},(_,i)=>file.start+i)).map(number=>({
        number,state:"queued",runId:null,claimId:null,
        claimedAt:null,stage:"queued",stageStatus:"queued",questionCount:0,figureCount:0,hasReconstruction:false,
        error:null,
      }));
      if(pages.length>100)fail("INVALID_FIELDS");
      await ref.update({
        artifactId:artifact.id,documentPages:total,pages,
        state:"running",needsAttentionPolling:false,error:null,updatedAt:time(),
      });
      return {jobId,state:"running",pageCount:pages.length,documentPages:total,
        target:file.target,budgetAuthority:"mimo"};
    }catch(error){
      const code=error?.code||"MIMO_UPSTREAM_UNAVAILABLE";
      await ref.update({state:code==="MIMO_OUTCOME_UNKNOWN"?"attention":"failed",
        error:code,updatedAt:time()});
      if(error instanceof ExtractionError)throw error;
      fail("MIMO_UPSTREAM_UNAVAILABLE");
    }
  }

  async function owned(auth,id){
    const uid=await authorizeExtractionRole(db,auth);
    if(typeof id!=="string"||!SHA.test(id))fail("INVALID_FIELDS");
    const ref=parentRef(id),snap=await ref.get();
    if(!snap.exists||snap.data()?.uid!==uid)fail("JOB_NOT_FOUND");
    return {ref,job:snap.data()};
  }
  function summarize(job){
    return {
      jobId:job.jobId,state:job.state,error:job.error||null,
      fileName:job.fileName,target:job.target,displayName:job.displayName||null,archived:job.archived===true,removed:job.removed===true,
      createdAt:job.createdAt,updatedAt:job.updatedAt,
      contentType:job.contentType,selectedPages:job.selectedPages??null,pageStart:job.pageStart??1,pageEnd:job.pageEndRequested??0,documentPages:job.documentPages||0,pageCount:job.pages?.length||0,
      completed:(job.pages||[]).filter(x=>x.state==="completed").length,
      attention:(job.pages||[]).filter(x=>x.state==="attention").length,
      totalUsd:job.totalUsd??null,reservedUsd:job.reservedUsd??0,perPageUsd:job.nativePageLimit??job.perPageUsd??null,
      ...(job.autoDraft&&!job.quizId&&!job.importJobId&&["pending","figures","source","retrying"].includes(job.draftStatus)
        ?{draftDelayed:now()-(job.draftProgressAt||Date.parse(job.updatedAt||job.createdAt))>180000}:{}),
      ...(job.finalCheck?{reviewStatus:job.finalCheck.status}:{}),
      omittedPages:job.omittedPages||[],qualityIssues:job.qualityIssues||[],missingFigures:job.missingFigures||[],autoDraft:job.autoDraft===true,draftStatus:job.draftStatus||null,quizId:job.quizId||null,importJobId:job.importJobId||null,
      budgetAuthority:"mimo",orchestrator:job.orchestrator||"legacy",canCancel:job.orchestrator==="mimo"&&!!job.mimoDocumentId&&["running","attention","budget_exhausted"].includes(job.state)&&!job.draftStatus,
      pages:(job.pages||[]).map(p=>({
        number:p.number,state:p.state,runId:p.runId||null,attempt:p.attempt||1,
        priorRunIds:p.priorRunIds||[],
        questionCount:p.questionCount||0,figureCount:p.figureCount||0,
        ...(typeof p.reviewSaved==="boolean"?{reviewSaved:p.reviewSaved,approvedCount:p.approvedCount||0}:{}),
        hasReconstruction:p.hasReconstruction===true,
        recoveredFromCheckpoint:p.recoveredFromCheckpoint===true,
        verificationUnusable:p.verificationUnusable===true,
        error:p.error||null,
        stage:p.stage||"queued",stageStatus:p.stageStatus||"pending",
        retryAt:typeof p.retryAt==="string"&&p.retryAt.length<=35&&Number.isFinite(Date.parse(p.retryAt))?p.retryAt:null,
        retryCount:Number.isInteger(p.retryCount)&&p.retryCount>=0&&p.retryCount<=100?p.retryCount:0,
        ...(p.retryBlocked?{retryBlocked:true}:{}),
        ...(p.diagnosticCode?{diagnosticCode:p.diagnosticCode,
          ...(p.diagnosticHttpStatus?{diagnosticHttpStatus:p.diagnosticHttpStatus}:{})}:{}),
      })),
    };
  }
  // A background import can finish between sweeps. Read only the owner's
  // receipts and never start a second import from a status request.
  async function draftReceipts(rows,uid){
    const waiting=rows.filter(row=>row.importJobId&&!row.quizId&&row.target==="quiz");
    if(!waiting.length)return;
    const refs=waiting.map(row=>db.doc("jobs/"+row.importJobId));
    const snaps=db.getAll?await db.getAll(...refs):await Promise.all(refs.map(ref=>ref.get()));
    waiting.forEach((row,i)=>{
      const receipt=snaps[i]?.data();
      if(receipt?.kind!=="import"||receipt.requestedBy!==uid||!receipt.input?.background)return;
      if(receipt.status==="succeeded"&&receipt.result?.quizId){
        row.quizId=receipt.result.quizId;
        row.draftStatus="ready";
      }else if(["failed","cancelled"].includes(receipt.status)){
        row.draftStatus="import_failed";
      }else if(["queued","running"].includes(receipt.status)){
        row.draftStatus="saving";
        row.importProgress={processed:receipt.progress?.processed||0,total:receipt.progress?.total||0};
        const changed=receipt.updatedAt?.toMillis?.();
        row.draftDelayed=Number.isFinite(changed)&&now()-changed>180000;
      }
    });
  }
  async function list({auth,data}){
    const uid=await authorizeExtractionRole(db,auth);
    if(data&&(!isObj(data)||Object.keys(data).some(k=>k!=="limit"&&k!=="before")))
      fail("INVALID_FIELDS");
    const limit=data?.limit??20;
    if(!Number.isInteger(limit)||limit<1||limit>30)fail("INVALID_FIELDS");
    const {docs,before}=await historyPage(db,"mimoBatchJobs",uid,data?.before,limit,fail);
    const jobs=docs.map(x=>summarize(x.data())).map(({pages,...rest})=>rest);
    await draftReceipts(jobs,uid);
    return {...(before?{before}:{}),jobs};
  }
  async function status({auth,data}){
    if(!isObj(data)||Object.keys(data).some(k=>k!=="jobId"))fail("INVALID_FIELDS");
    const {job}=await owned(auth,data.jobId);
    if(job.state==="accepted"&&now()-Date.parse(job.createdAt)>180000)
      return {...summarize(job),state:"attention",error:"MIMO_OUTCOME_UNKNOWN"};
    const summary=summarize(job);
    await draftReceipts([summary],job.uid);
    if(job.finalCheck?.status==="complete"){
      const {version,count,findings}=job.finalCheck;
      summary.reviewReport={version,count,findings};
    }
    if(summary.quizId&&!job.quizId&&process.env.QUIZER_MIMO_FINAL_REVIEW==="true")summary.reviewStatus="pending";
    if(job.target==="quiz"&&job.autoDraft&&job.draftStatus&&job.draftStatus!=="review")return summary;
    // Backward compatible with jobs reviewed before parent summaries existed.
    if(job.state==="ready_review"){
      const missing=summary.pages.filter(p=>typeof p.reviewSaved!=="boolean");
      for(let i=0;i<missing.length;i+=20){
        const group=missing.slice(i,i+20);
        const refs=group.map(p=>recordRef(job.jobId,p.number));
        const snaps=typeof db.getAll==="function"?await db.getAll(...refs):await Promise.all(refs.map(ref=>ref.get()));
        group.forEach((p,index)=>{
          const row=snaps[index]?.exists?snaps[index].data():null;
          const items=row?.uid===job.uid?row.review?.items:null;
          p.reviewSaved=(row?.uid===job.uid&&Array.isArray(row.page?.questions)&&row.page.questions.length===0)||(Array.isArray(items)&&items.length>0&&items.every(item=>["approve","reject"].includes(item.decision)));
          p.approvedCount=p.reviewSaved&&Array.isArray(items)?items.filter(item=>item.decision==="approve").length:0;
        });
      }
    }
    return summary;
  }
  async function getPage({auth,data}){
    if(!isObj(data)||Object.keys(data).some(k=>!["jobId","pageNumber"].includes(k)))
      fail("INVALID_FIELDS");
    const {job}=await owned(auth,data.jobId);
    const n=data.pageNumber;
    if(!Number.isInteger(n)||!job.pages?.some(p=>p.number===n&&p.state==="completed"))
      fail("JOB_NOT_READY");
    const snap=await recordRef(job.jobId,n).get();
    if(!snap.exists||snap.data().uid!==job.uid)fail("JOB_NOT_READY");
    return {jobId:job.jobId,pageNumber:n,
      page:snap.data().page,review:snap.data().review||null,
      figures:snap.data().figures??null,answerKey:snap.data().answerKey||null,
      reviewVersion:snap.data().reviewVersion||0,
      hasReconstruction:job.pages.find(p=>p.number===n).hasReconstruction===true,
      recoveredFromCheckpoint:job.pages.find(p=>p.number===n).recoveredFromCheckpoint===true,
      verificationUnusable:job.pages.find(p=>p.number===n).verificationUnusable===true};
  }
  async function image({auth,data}){
    if(!isObj(data)||Object.keys(data).some(k=>!["jobId","pageNumber","figureIndex"].includes(k)))
      fail("INVALID_FIELDS");
    const {job}=await owned(auth,data.jobId);
    const p=job.pages?.find(p=>p.number===data.pageNumber);
    if(!p||p.state!=="completed"||!p.hasReconstruction||!p.runId)
      fail("JOB_NOT_READY");
    const index=data.figureIndex??0;
    if(!Number.isInteger(index)||index<0||index>11)fail("INVALID_FIELDS");
    if(data.figureIndex!==undefined){
      const record=await recordRef(job.jobId,p.number).get();
      if(!record.exists||record.data()?.uid!==job.uid||
         !record.data()?.figures?.some(x=>x.status==="completed"&&x.index===index))fail("JOB_NOT_READY");
    }
    const bytes=await transport().png(p.runId,index);
    if(bytes.length>4*1024*1024||!bytes.subarray(0,8)
      .equals(Buffer.from([137,80,78,71,13,10,26,10])))fail("MIMO_INVALID_RESPONSE");
    return {contentType:"image/png",base64:bytes.toString("base64"),
      byteLength:bytes.length,sha256:hash(bytes)};
  }


  async function retryFigure({auth,data}){
    if(!isObj(data)||Object.keys(data).some(k=>!["jobId","pageNumber","alias"].includes(k))||
      !Number.isInteger(data.pageNumber)||typeof data.alias!=="string"||!/^fig-q[1-9]\d{0,2}-[1-9]\d?\.png$/.test(data.alias))fail("INVALID_FIELDS");
    const {job,ref}=await owned(auth,data.jobId);
    const p=job.pages?.find(x=>x.number===data.pageNumber);
    if(!p||p.state!=="completed"||!p.runId)fail("JOB_NOT_READY");
    const record=recordRef(job.jobId,p.number),old=await record.get();
    if(!old.exists||old.data().uid!==job.uid||!old.data().figures?.some(x=>x.alias===data.alias))fail("JOB_NOT_READY");
    const mimo=transport();
    let result;
    try{result=await mimo.retryFigure(p.runId,data.alias);}catch(error){
      const existing=await mimo.run(p.runId);
      if(figureManifest(existing,old.data().page)?.find(x=>x.alias===data.alias)?.status!=="completed")throw error;
      result={status:"completed"};
    }
    const run=await mimo.run(p.runId),figures=figureManifest(run,old.data().page);
    if(!Array.isArray(figures))fail("MIMO_INVALID_RESPONSE");
    await db.runTransaction(async tx=>{
      const current=await tx.get(ref),snap=await tx.get(record),row=current.data();
      const at=row?.pages?.findIndex(x=>x.number===p.number)??-1;
      if(row?.uid!==job.uid||at<0||row.pages[at].runId!==p.runId||snap.data()?.uid!==job.uid)fail("JOB_NOT_READY");
      const merged=new Map((snap.data().figures||[]).map(x=>[x.alias,x]));
      for(const item of figures)if(merged.get(item.alias)?.status!=="completed")merged.set(item.alias,item);
      const next=[...merged.values()],pages=row.pages.slice();
      pages[at]={...pages[at],hasReconstruction:next.some(x=>x.status==="completed")};
      tx.update(record,{figures:next});tx.update(ref,{pages,updatedAt:time()});
    });
    return {status:result.status,alias:data.alias};
  }
  async function reviewPage({auth,data}){
    if(!isObj(data)||Object.keys(data).some(k=>![
      "jobId","pageNumber","sourceSha256","expectedVersion","decisions"
    ].includes(k)))fail("INVALID_FIELDS");
    const {job}=await owned(auth,data.jobId);
    const n=data.pageNumber,decisions=data.decisions;
    if(job.digest!==data.sourceSha256||!Number.isInteger(n)||
        !Number.isInteger(data.expectedVersion)||data.expectedVersion<0||
        !Array.isArray(decisions)||decisions.length>150||
        !job.pages?.some(p=>p.number===n&&p.state==="completed"))
      fail("INVALID_FIELDS");
    const ref=recordRef(job.jobId,n),snapshot=await ref.get();
    if(!snapshot.exists||snapshot.data().uid!==job.uid)fail("JOB_NOT_READY");
    const extracted=snapshot.data().page;
    let review=createExtractionReview({schema:extracted.schema,
      quality_status:extracted.quality_status,questions:extracted.questions},
      extracted.source);
    if(decisions.length!==review.items.length)fail("INVALID_FIELDS");
    const seen=new Set();
    for(const d of decisions){
      if(!isObj(d)||typeof d.itemId!=="string"||seen.has(d.itemId))
        fail("INVALID_FIELDS");
      seen.add(d.itemId);
      // A generated diagram becomes importable only after explicit teacher
      // review AND an owner-scoped, ready Quizer image asset reference.
      if(d.action==="approve"){
        for(const assetId of Object.values(d.figure_assets||{})){
          if(typeof assetId!=="string"||!/^[a-zA-Z0-9_-]{1,128}$/.test(assetId))
            fail("INVALID_FIELDS");
          const image=await db.doc("assets/"+assetId).get();
          if(!image.exists||image.data()?.ownerId!==job.uid||
            image.data()?.status!=="ready"||image.data()?.kind!=="image")
            fail("INVALID_FIGURE_ASSET");
        }
      }
      review=decideExtractionQuestion(review,d.itemId,{
        action:d.action,edits:d.edits||{},
        figure_assets:d.figure_assets||{},
        verified_against_source:d.verified_against_source===true,
        manual_marking_confirmed:d.manual_marking_confirmed===true,
        reason:d.reason??null,
      },job.uid);
    }
    if(review.items.some(item=>item.decision==="pending"))fail("INVALID_FIELDS");
    const approved=review.items.filter(item=>item.decision==="approve").length;
    if(approved){
      // Source/answer/figure/Quizer schema and TeX parser round trip.
      prepareReviewedExtractionImport(review,{title:"Reviewed page "+n});
    }
    await db.runTransaction(async tx=>{
      const parentDocument=parentRef(job.jobId);
      const [current,parent]=await Promise.all([tx.get(ref),tx.get(parentDocument)]);
      if(!current.exists||current.data().uid!==job.uid||
        !parent.exists||parent.data().uid!==job.uid)
        fail("JOB_NOT_READY");
      if((current.data().reviewVersion||0)!==data.expectedVersion)
        fail("REVIEW_VERSION_CONFLICT");
      const pages=parent.data().pages||[];
      const index=pages.findIndex(p=>p.number===n&&p.state==="completed");
      if(index<0)fail("JOB_NOT_READY");
      const updated=pages.slice();
      updated[index]={...pages[index],reviewSaved:true,approvedCount:approved};
      tx.update(ref,{review,reviewVersion:data.expectedVersion+1,
        reviewedAt:time(),approvedCount:approved});
      tx.update(parentDocument,{pages:updated,updatedAt:time()});
    });
    return {jobId:job.jobId,pageNumber:n,
      approvedCount:approved,reviewVersion:data.expectedVersion+1};
  }
  async function prepared({auth,data}){
    if(!isObj(data)||Object.keys(data).some(k=>k!=="jobId"))fail("INVALID_FIELDS");
    const {job}=await owned(auth,data.jobId);
    if(job.state!=="ready_review"||!Array.isArray(job.pages)||
      job.pages.some(p=>p.state!=="completed"))fail("JOB_NOT_READY");
    const all=[];
    for(const p of job.pages){
      const snap=await recordRef(job.jobId,p.number).get();
      if(!snap.exists||snap.data().uid!==job.uid)fail("JOB_NOT_READY");
      if(Array.isArray(snap.data().page?.questions)&&snap.data().page.questions.length===0)continue;
      const review=snap.data().review;
      if(!review||review.items?.some(item=>!["approve","reject"].includes(item.decision)))
        fail("REVIEW_INCOMPLETE");
      if(!review.items.some(item=>item.decision==="approve"))continue;
      const verified=prepareReviewedExtractionImport(review,{title:"Reviewed page "+p.number});
      all.push(...verified.items);
      if(all.length>500)fail("MIMO_INVALID_EXTRACTION");
    }
    if(!all.length)fail("REVIEW_INCOMPLETE");
    const title="Reviewed mathematics extraction";
    const latex="\\quiztitle{"+title+"}\n"+
      all.map(item=>item.tex).join("\n\n")+"\n";
    if(Buffer.byteLength(latex,"utf8")>750000)fail("MIMO_INVALID_EXTRACTION");
    return {schema:"quizer.reviewed_import.v1",sourceJobId:job.jobId,
      title,items:all,latex,required_assets:[...new Set(all.flatMap(item=>
        Object.keys(item.content.questionAssetBindings||{})))].sort(),
      automatically_saved:false,published:false};
  }

  // Vision PDF pages send image + text to a shared model credential.
  // Keep at most one page per document in flight until actual provider TPM
  // admission is available. This avoids a 3-page burst; it is NOT a global
  // per-model token limiter and does not guarantee provider acceptance.
  const MAX_ACTIVE_PAGES_PER_DOCUMENT=1;

  // Worker-only: not callable by the browser. Claims are transactionally fenced.
  async function claim(jobId){
    let selected=null;
    const ref=parentRef(jobId);
    await db.runTransaction(async tx=>{
      selected=null;
      const snap=await tx.get(ref);
      if(!snap.exists||snap.data().state!=="running")return;
      const job=snap.data(),pages=job.pages||[];
      const active=pages.filter(p=>["submitted","claiming"].includes(p.state)).length;
      if(active>=MAX_ACTIVE_PAGES_PER_DOCUMENT)return;
      const next=pages.findIndex(p=>p.state==="queued");
      if(next<0)return;
      const reservedUsd=Math.round(((job.reservedUsd||0)+(job.perPageUsd??0.30))*100)/100;
      if(reservedUsd>Math.min(job.totalUsd??1,1)){
        tx.update(ref,{state:"budget_exhausted",updatedAt:time()});return;
      }
      const page={...pages[next],state:"claiming",
        claimId:randomUUID(),claimedAt:time()};
      const changed=pages.slice();changed[next]=page;
      tx.update(ref,{pages:changed,reservedUsd,budgetAuthority:"mimo",updatedAt:time()});
      selected={job:{...job,pages:changed},page};
    });
    return selected;
  }
  async function mark(jobId,pageNumber,from,patch,jobPatch={}){
    const ref=parentRef(jobId);
    let updated=false;
    await db.runTransaction(async tx=>{
      const snap=await tx.get(ref);
      if(!snap.exists)return;
      const job=snap.data(),pages=job.pages||[];
      const at=pages.findIndex(p=>p.number===pageNumber);
      if(at<0||pages[at].state!==from.state||
        (from.claimId&&pages[at].claimId!==from.claimId)||
        (from.runId&&pages[at].runId!==from.runId))return;
      const changed=pages.slice();changed[at]={...pages[at],...patch};
      const hasAttention=changed.some(p=>p.state==="attention");
      const complete=changed.every(p=>p.state==="completed");
      // Budget exhaustion/attention stops NEW paid calls, but must not
      // conceal in-flight submissions or their independently saved results.
      const nextState=complete?"ready_review":job.state==="budget_exhausted"?"budget_exhausted":hasAttention?"attention":"running";
      tx.update(ref,{pages:changed,state:nextState,...(complete&&job.autoDraft&&!job.draftStatus?{draftStatus:"pending",draftNextAt:now()}:{}),
        needsAttentionPolling:nextState!=="running"&&changed.some(p=>p.state==="submitted"),
        updatedAt:time(),...jobPatch});
      updated=true;
    });
    return updated;
  }
  async function dispatch(jobId,selection){
    const {job,page}=selection;
    try{
      const mimo=transport();
      const run=await mimo.start(sourceInput(job,page.number),
        job.uid, "batch_"+hash(jobId+":"+page.number+((page.attempt||1)>1?":attempt:"+page.attempt:"")).slice(0,48),job.workflowVersion??1,job.perPageUsd??0.30,job.workflowId);
      await mark(jobId,page.number,{state:"claiming",claimId:page.claimId},
        {state:"submitted",runId:run.id,stage:"processor",stageStatus:"queued",error:null});
    }catch(error){
      // Important: even a timeout could have submitted a paid run.
      await mark(jobId,page.number,{state:"claiming",claimId:page.claimId},
        {state:"attention",error:error?.code||"MIMO_OUTCOME_UNKNOWN"});
    }
  }
  async function poll(job,p,fromState="submitted"){
    try{
      const mimo=transport(),run=await mimo.run(p.runId);
      if(run.status==="completed"){
        let page,recoveredFromCheckpoint,verificationUnusable,answerKey;
        try{
          ({page,recoveredFromCheckpoint,verificationUnusable,answerKey}=completedPageForReview(
            run,pageSource(job,p.number),{contentType:job.contentType}));
        }catch{fail("MIMO_INVALID_EXTRACTION");}
        const figures=figureManifest(run,page);
        const hasReconstruction=figures===null?run.output?.nodes?.compile_png?.status==="completed":figures.some(x=>x.status==="completed");
        // Persist the validated result exactly once. Competing sweep and
        // owner reconciliation calls must NEVER overwrite a teacher's review.
        const checkpoint=recordRef(job.jobId,p.number);
        await db.runTransaction(async tx=>{
          const existing=await tx.get(checkpoint);
          if(existing.exists){
            if(existing.data()?.uid!==job.uid)fail("JOB_NOT_FOUND");
            return;
          }
          tx.create(checkpoint,{
            uid:job.uid,jobId:job.jobId,pageNumber:p.number,page,figures,answerKey:answerKey||null,
            review:null,reviewVersion:0,completedAt:time(),
            recoveredFromCheckpoint,verificationUnusable,
          });
        });
        await mark(job.jobId,p.number,{state:fromState,runId:p.runId},{
          state:"completed",questionCount:page.questions.length,
          ...(!page.questions.length?{reviewSaved:true,approvedCount:0}:{}),
          figureCount:page.questions.filter(q=>q.has_figure).length,
          hasReconstruction,recoveredFromCheckpoint,verificationUnusable,
          stage:"output",stageStatus:"completed",retryAt:null,error:null,
        });
      }else if(["failed","cancelled","waiting_for_review"].includes(run.status)){
        await mark(job.jobId,p.number,{state:fromState,runId:p.runId},
          {state:"attention",stageStatus:"failed",retryAt:null,
            error:"MIMO_RUN_"+run.status.toUpperCase(),
            retryBlocked:blocksPaidRetry(run),...safeMimoRunDiagnostic(run.output)});
      }
      if(["running","queued","dispatch_failed","started","interrupted"].includes(run.status)){
        // A previously uncertain run with an already-known ID can be
        // reattached to normal polling: no additional /runs POST is needed.
        const reattached=fromState==="attention";
        const patch=reattached?{state:"submitted",error:null}:{};
        if(run.status==="dispatch_failed"){if(reattached||p.stageStatus!=="pending")await mark(job.jobId,p.number,{state:fromState,runId:p.runId},{...patch,stage:"processor",stageStatus:"pending",error:null});return;}
        const retryAt=run.status==="queued"&&typeof run.next_attempt_at==="string"&&
          Number.isFinite(Date.parse(run.next_attempt_at))&&
          Date.parse(run.next_attempt_at)>now()
          ?run.next_attempt_at:null;
        const retryCount=Number.isInteger(run.rate_limit_deferrals)?
          Math.min(100,Math.max(0,run.rate_limit_deferrals)):0;
        if(retryAt!==p.retryAt||retryCount!==(p.retryCount||0)){
          patch.retryAt=retryAt;patch.retryCount=retryCount;
          if(retryAt){patch.stage="processor";patch.stageStatus="pending";}
        }
        // A paused provider call should not trigger a supplemental timeline GET.
        if(retryAt){
          if(reattached||Object.keys(patch).length)
            await mark(job.jobId,p.number,{state:fromState,runId:p.runId},patch);
          return;
        }
        try{
          const {id,status}=publicBatchStage(await mimo.timeline(p.runId));
          if(id!==p.stage||status!==p.stageStatus){
            patch.stage=id;patch.stageStatus=status;
          }
        }catch{ /* Timeline is supplemental; run status is authoritative. */ }
        if(reattached||Object.keys(patch).length)
          await mark(job.jobId,p.number,{state:fromState,runId:p.runId},patch);
      }
      // A running Mimo job is simply polled at the next scheduled tick.
    }catch(error){
      if(error?.code==="MIMO_RATE_LIMITED"||error?.code==="MIMO_UPSTREAM_UNAVAILABLE")
        return;
      await mark(job.jobId,p.number,{state:fromState,runId:p.runId},
        {state:"attention",error:error?.code||"MIMO_OUTCOME_UNKNOWN"});
    }
  }
  // Owner-invoked recovery of durable, known run IDs. There are NO artifact
  // uploads or /runs POST calls here. A failed run remains failed; an
  // indeterminate dispatch with no runId is intentionally not replayed.
  async function syncNative(job){
    const mimo=transport(),ref=parentRef(job.jobId);
    // Only a durable native intent may create/recover the parent. POST is
    // idempotent at Mimo. Never fall back to independent paid page runs.
    const remote=job.mimoDocumentId?await mimo.document(job.mimoDocumentId):await mimo.startDocument(job);
    if(!Array.isArray(remote.pages)||remote.pages.length<1||remote.pages.length>100||
      !Number.isInteger(remote.document_pages)||remote.document_pages<1||remote.document_pages>100||
      remote.artifact_id!==job.artifactId)fail("MIMO_INVALID_RESPONSE");
    // Reviewable PDF fragments and failed diagrams still have completed
    // text runs. Read them for private drafts, never replay a provider call.
    const recoverable=r=>job.autoDraft && job.contentType==="application/pdf" &&
      r.status==="quality_failed" && Boolean(r.run_id);
    const remotePages=remote.pages;
    const end=job.pageEndRequested||remote.document_pages;
    const expectedPages=job.selectedPages??Array.from({length:Math.max(0,end-job.pageStart+1)},(_,i)=>job.pageStart+i);
    if((job.documentPages&&remote.document_pages!==job.documentPages)||
       (job.mimoDocumentId&&job.mimoDocumentId!==remote.id)||
       remotePages.length!==expectedPages.length||
       remote.page_count!==remotePages.length||
       remote.workflow_id!==pageWorkflow(job)||remote.version!==job.workflowVersion||
       (job.nativePageLimit&&(!(remote.per_page_usd>0)||typeof remote.per_page_usd!=="number"||
           remote.per_page_usd>(job.retryPageLimit??job.nativePageLimit)||remote.quality_retries!==0)))fail("MIMO_INVALID_RESPONSE");
    const runIds=remotePages.map(p=>p?.run_id).filter(Boolean);
    if(new Set(runIds).size!==runIds.length||remotePages.some(p=>!isObj(p)||
        (p.status==="completed"&&!p.run_id)))fail("MIMO_INVALID_RESPONSE");
    if(new Set(remotePages.map(p=>p.page_number)).size!==remotePages.length||
      remotePages.some(p=>!Number.isInteger(p.page_number)||!expectedPages.includes(p.page_number)||p.page_number>remote.document_pages||
      (job.pageEndRequested&&p.page_number>job.pageEndRequested)||!Number.isInteger(p.revision)||p.revision<1))fail("MIMO_INVALID_RESPONSE");
    remotePages.sort((a,b)=>a.page_number-b.page_number);
    // Keep provider payloads out of Firestore. Read at most five new failure
    // receipts per sweep and reuse the decision only for the same revision.
    const failures=new Map();
    let remaining=5,moreFailures=false;
    for(const page of remotePages){
      if(page.status!=="failed"||!page.run_id)continue;
      const old=job.pages?.find(p=>p.number===page.page_number);
      if(old?.failureChecked&&old.runId===page.run_id&&old.attempt===page.revision)continue;
      if(!remaining--){moreFailures=true;break;}
      try{
        const run=await mimo.run(page.run_id);
        if(run.id!==page.run_id||run.status!=="failed")continue;
        failures.set(page.run_id,{...safeMimoRunDiagnostic(run.output),
          ...(PUBLIC_STAGE_IDS.includes(run.output?.node_id)?{stage:run.output.node_id}:{}),
          retryBlocked:blocksPaidRetry(run),failureChecked:true});
      }catch{/* A missing receipt is never permission to resend. */}
    }
    // Commit the parent ID before fetching results. Older polls cannot
    // replace a newer page revision or a teacher-reviewed checkpoint.
    await db.runTransaction(async tx=>{
      const row=(await tx.get(ref)).data();
      if(row?.state==="cancelled")return;
      if(!row||row.orchestrator!=="mimo"||row.artifactId!==job.artifactId||
        (row.mimoDocumentId&&row.mimoDocumentId!==remote.id))fail("JOB_NOT_READY");
      const old=new Map((row.pages||[]).map(p=>[p.number,p]));
      const pages=remotePages.map(r=>{
        const before=old.get(r.page_number);
        if(before?.state==="completed"||(before?.attempt||1)>r.revision)return before;
        if(before?.state==="attention"&&before.error==="MIMO_INVALID_EXTRACTION"&&before.runId===r.run_id&&(before.attempt||1)===r.revision&&before.recoveryAdapter===3)return before;
        const status=recoverable(r)?"completed":r.status;
        const same=before?.runId===r.run_id&&before?.attempt===r.revision;
        if(before?.runId&&before.attempt===r.revision&&!same)return before;
        const keepFailure=same&&status==="failed"&&before.failureChecked;
        const failure=failures.get(r.run_id);
        const blocked=!job.nativePageLimit||r.revision>=3||!r.run_id||
          ["waiting_for_review","missing_run"].includes(status)||
          (status==="failed"&&(failure?.retryBlocked??(keepFailure?before.retryBlocked:true)));
        const terminal=["failed","cancelled","waiting_for_review","quality_failed","missing_run"].includes(status);
        return {...(before||{}),number:r.page_number,attempt:r.revision,runId:r.run_id||null,priorRunIds:r.prior_run_ids||[],
          state:terminal?"attention":r.run_id?"submitted":"queued",
          stage:status==="completed"?"output":failure?.stage||(same&&before.stage)||"processor",
          diagnosticCode:failure?.diagnosticCode??(keepFailure?before.diagnosticCode:null)??null,
          diagnosticHttpStatus:failure?.diagnosticHttpStatus??(keepFailure?before.diagnosticHttpStatus:null)??null,
          failureChecked:Boolean(keepFailure||failure),retryBlocked:terminal&&blocked,
          stageStatus:terminal?"failed":status==="completed"?"running":status==="running"?"running":"pending",
          error:terminal?(status==="quality_failed"?"MIMO_INVALID_EXTRACTION":"MIMO_RUN_"+status.toUpperCase()):null,
          retryAt:r.next_attempt_at||null,questionCount:before?.questionCount||0,figureCount:before?.figureCount||0};
      });
      const all=pages.every(p=>p.state==="completed");
      const active=pages.some(p=>["submitted","queued"].includes(p.state));
      tx.update(ref,{mimoDocumentId:remote.id,documentPages:remote.document_pages,pages,
        ...(row.retryPageLimit===1&&remote.per_page_usd===1?{nativePageLimit:1}:{}),
        ...(all&&row.autoDraft&&!row.draftStatus?{draftStatus:"pending",draftNextAt:now()}:{}),state:all?"ready_review":active?"running":"attention",needsAttentionPolling:!active&&moreFailures,
        error:null,updatedAt:time()});
    });
    // Retrieve only newly completed page output. Existing review rows are
    // never replaced; fetches are bounded per sweep.
    const current=(await ref.get()).data();
    if(current.state==="cancelled")return;
    const todo=remotePages.filter(r=>(r.status==="completed"||recoverable(r))&&current.pages.some(p=>p.number===r.page_number&&p.state==="submitted"&&p.runId===r.run_id));
    const pending=todo.slice(0,5);
    let packed;
    if(pending.length>1&&!pending.some(recoverable)&&process.env.QUIZER_MIMO_BATCH_OUTPUTS==="true"){
      packed=await mimo.pageOutputs(remote.id,pending);
    }
    for(const r of pending){
      let result;
      try{result=packed?packed.get(r.run_id):await mimo.run(r.run_id);}catch{continue;}
      if(!result)continue;
      if(result.id!==r.run_id||result.status!=="completed")continue;
      let validated;
      try{validated=completedPageForReview(result,pageSource(current,r.page_number),{contentType:current.contentType});}catch{}
      if(recoverable(r)&&validated){
        const questions=validated.page.questions;
        if(!questions.some(q=>["continued_from_previous_page","continues_next_page"].includes(q.continuation)||
            q.has_figure&&q.figure_description||
            current.workflowId==="qnext_document_page"&&current.workflowVersion===2&&
              q.question_type==="multiple_choice"&&q.answer===null))validated=null;
        else validated.verificationUnusable=true;
      }
      await db.runTransaction(async tx=>{
        const snap=await tx.get(ref),record=recordRef(job.jobId,r.page_number),existing=await tx.get(record),row=snap.data();
        const pages=row?.pages||[],at=pages.findIndex(p=>p.number===r.page_number),old=pages[at];
        if(row?.state==="cancelled"||!old||old.runId!==r.run_id||old.attempt!==r.revision||old.state!=="submitted")return;
        const next=pages.slice();
        if(!validated){
          next[at]={...old,state:"attention",retryBlocked:!job.nativePageLimit||old.attempt>=3,error:"MIMO_INVALID_EXTRACTION",stageStatus:"failed",recoveryAdapter:3};
        }else{
          const {page,recoveredFromCheckpoint,verificationUnusable,answerKey}=validated;
          const figures=figureManifest(result,page);
          if(!existing.exists)tx.create(record,{uid:job.uid,jobId:job.jobId,pageNumber:r.page_number,page,figures,answerKey:answerKey||null,review:null,reviewVersion:0,completedAt:time(),recoveredFromCheckpoint,verificationUnusable});
          else if(existing.data()?.uid!==job.uid)fail("JOB_NOT_FOUND");
          const saved=existing.exists?existing.data().page:page;
          next[at]={...old,state:"completed",questionCount:saved.questions.length,
            ...(!saved.questions.length?{reviewSaved:true,approvedCount:0}:{}),figureCount:saved.questions.filter(q=>q.has_figure).length,
            hasReconstruction:figures===null?result.output?.nodes?.compile_png?.status==="completed":figures.some(x=>x.status==="completed"),recoveredFromCheckpoint,verificationUnusable,
            stage:"output",stageStatus:"completed",error:null,retryAt:null};
        }
        const all=next.every(p=>p.state==="completed"),active=next.some(p=>["submitted","queued"].includes(p.state));
        tx.update(ref,{pages:next,...(all&&row.autoDraft&&!row.draftStatus?{draftStatus:"pending",draftNextAt:now()}:{}),state:all?"ready_review":active?"running":"attention",needsAttentionPolling:!active&&moreFailures,updatedAt:time()});
      });
    }
  }
  async function reconcile({auth,data}){
    if(!isObj(data)||Object.keys(data).some(k=>k!=="jobId"))
      fail("INVALID_FIELDS");
    const {job}=await owned(auth,data.jobId);
    if(job.orchestrator==="mimo"){
      await syncNative(job);
      return {...summarize((await parentRef(job.jobId).get()).data()),checkedExistingRuns:0,neverStartedNewRuns:!!job.mimoDocumentId};
    }
    const known=(job.pages||[]).filter(p=>
      p.state==="attention"&&typeof p.runId==="string"&&p.runId.length>0);
    // A bounded number of status GETs avoids an untrusted client demanding
    // unbounded polling. All remaining pages can be checked in later calls.
    for(const page of known.slice(0,10))
      await poll(job,page,"attention");
    const current=await parentRef(job.jobId).get();
    if(!current.exists||current.data()?.uid!==job.uid)fail("JOB_NOT_FOUND");
    return {...summarize(current.data()),checkedExistingRuns:Math.min(known.length,10),
      neverStartedNewRuns:true};
  }

  async function retryNativePage(ref,job,number,attempt){
    // Migrate the old automatic split only on an authorized retry. Persist
    // intent first so a lost response can be reconciled without resubmission.
    const shared=job.totalUsd===1&&job.perPageUsd===0.30&&job.pages.length>0&&
      job.nativePageLimit===Math.floor(1e6/(5*job.pages.length))/1e6;
    if(shared)await ref.update({retryPageLimit:1});
    await transport().retryDocumentPage(job.mimoDocumentId,number,attempt,shared);
    if(shared)job.retryPageLimit=1;
  }

  async function retryDocument({auth,data}){
    if(!isObj(data)||Object.keys(data).some(k=>k!=="jobId"))fail("INVALID_FIELDS");
    const {job,ref}=await owned(auth,data.jobId);
    if(job.orchestrator==="mimo"){
      if(!job.mimoDocumentId)fail("JOB_NOT_READY");
      // Reconcile paid results before retry. The Mimo document API alone
      // determines which pages are defective and safely eligible.
      await syncNative(job);
      const current=(await ref.get()).data();
      // The published Mimo API accepts page-level retries. A lost response
      // is fenced by the expected revision. Never resubmit unknown deliveries.
      const pages=current.pages.filter(p=>!p.retryBlocked&&p.state==="attention"&&p.runId&&p.attempt<3&&
        ["MIMO_RUN_FAILED","MIMO_RUN_CANCELLED","MIMO_INVALID_EXTRACTION","MIMO_RUN_QUALITY_FAILED"].includes(p.error));
      let retryCount=0;
      for(const page of pages.slice(0,10)){
        if(retryCount>=3)break;
        const run=await transport().run(page.runId);
        if(run.id!==page.runId||blocksPaidRetry(run)||
           (run.status==="completed"&&page.error!=="MIMO_INVALID_EXTRACTION"))continue;
        await retryNativePage(ref,current,page.number,page.attempt);
        retryCount++;
      }
      if(retryCount)await syncNative(current);
      return {...summarize((await ref.get()).data()),retryCount};
    }
    // Historical image jobs use one legacy page. Preserve their receipts.
    const pages=(job.pages||[]).filter(p=>p.state==="attention"&&p.runId&&
      ["MIMO_RUN_FAILED","MIMO_RUN_CANCELLED","MIMO_INVALID_EXTRACTION"].includes(p.error)&&(p.attempt||1)<3);
    if(pages.length===1&&job.pages.length===1){
      await retryPage({auth,data:{jobId:job.jobId,pageNumber:pages[0].number,expectedAttempt:pages[0].attempt||1}});
      return {...summarize((await ref.get()).data()),retryCount:1};
    }
    return {...summarize((await ref.get()).data()),retryCount:0};
  }

  async function retryPage({auth,data}){
    if(!isObj(data)||Object.keys(data).some(k=>!["jobId","pageNumber","expectedAttempt"].includes(k))||
      !Number.isInteger(data.pageNumber)||!Number.isSafeInteger(data.expectedAttempt)||data.expectedAttempt<1)fail("INVALID_FIELDS");
    const {ref,job}=await owned(auth,data.jobId);
    const page=(job.pages||[]).find(p=>p.number===data.pageNumber);
    if(!page||page.state!=="attention"||!page.runId||(page.attempt||1)!==data.expectedAttempt||data.expectedAttempt>=3)fail("JOB_NOT_READY");
    if(page.retryBlocked)fail("JOB_NOT_READY");
    const run=await transport().run(page.runId);
    if(run.id!==page.runId||blocksPaidRetry(run))fail("JOB_NOT_READY");
    if(run.status==="completed"&&page.error!=="MIMO_INVALID_EXTRACTION")fail("JOB_NOT_READY");
    if(job.orchestrator==="mimo"){
      if(!job.mimoDocumentId||!job.nativePageLimit)fail("JOB_NOT_READY");
      await retryNativePage(ref,job,page.number,data.expectedAttempt);
      await syncNative(job);
      return summarize((await ref.get()).data());
    }
    if(run.status==="completed"){
      let recovered=false;
      try{completedPageForReview(run,pageSource(job,page.number),{contentType:job.contentType});recovered=true;}catch{}
      if(recovered){await poll(job,page,"attention");return summarize((await ref.get()).data());}
    }
    await db.runTransaction(async tx=>{
      const snap=await tx.get(ref),checkpoint=await tx.get(recordRef(job.jobId,page.number));
      const current=snap.data(),pages=current?.pages||[];
      const at=pages.findIndex(p=>p.number===page.number),old=pages[at];
      if(!current||current.uid!==job.uid||!old||old.state!=="attention"||old.runId!==page.runId||(old.attempt||1)!==data.expectedAttempt||checkpoint.exists)fail("JOB_NOT_READY");
      const next=pages.slice();
      next[at]={...old,state:"queued",attempt:data.expectedAttempt+1,priorRunIds:[...(old.priorRunIds||[]),old.runId].slice(-50),runId:null,claimId:null,claimedAt:null,error:null,stage:"queued",stageStatus:"queued",retryAt:null,retryCount:0,retryBlocked:false,diagnosticCode:null,diagnosticHttpStatus:null};
      // Other attention pages may still need reconciliation. Retrying a
      // confirmed failure must not replay them or invalidate successful reviews.
      tx.update(ref,{pages:next,state:"running",budgetAuthority:"mimo",error:null,
        needsAttentionPolling:false,updatedAt:time()});
    });
    return summarize((await ref.get()).data());
  }
  async function resumeBudget({auth,data}){
    if(!isObj(data)||Object.keys(data).some(k=>k!=="jobId"))fail("INVALID_FIELDS");
    const {ref,job}=await owned(auth,data.jobId);
    await db.runTransaction(async tx=>{
      const row=(await tx.get(ref)).data();
      if(!row||row.uid!==job.uid||row.state!=="budget_exhausted")fail("JOB_NOT_READY");
      const pages=row.pages||[];
      tx.update(ref,{state:pages.some(p=>p.state==="attention")?"attention":pages.every(p=>p.state==="completed")?"ready_review":"running",budgetAuthority:"mimo",error:null,needsAttentionPolling:pages.some(p=>p.state==="submitted"),updatedAt:time()});
    });
    return summarize((await ref.get()).data());
  }
  async function sweep(max=6){
    if(!Number.isInteger(max)||max<1||max>10)throw Error("Invalid sweep size");
    // Old attention/budget-exhausted jobs must never occupy the runnable
    // dispatch slots. updatedAt rotates equally old jobs fairly.
    // Requires Firestore composites (state,updatedAt) and
    // (needsAttentionPolling,updatedAt), installed BEFORE this function.
    const runnable=await db.collection("mimoBatchJobs")
      .where("state","==","running").orderBy("updatedAt","asc").limit(max).get();
    const unfinished=await db.collection("mimoBatchJobs")
      .where("needsAttentionPolling","==",true)
      .orderBy("updatedAt","asc").limit(Math.min(2,max)).get();
    const jobs=new Map();
    for(const doc of [...runnable.docs,...unfinished.docs])jobs.set(doc.id,doc);
    let visited=0;
    for(const doc of jobs.values()){
      const job=doc.data();visited++;
      if(job.orchestrator==="mimo"){
        try{await syncNative(job);}catch{await parentRef(job.jobId).update({updatedAt:time()});}
        continue;
      }
      const stale=(job.pages||[]).find(p=>p.state==="claiming"&&
        now()-Date.parse(p.claimedAt)>180000);
      if(stale){
        await mark(job.jobId,stale.number,{state:"claiming",claimId:stale.claimId},
          {state:"attention",error:"MIMO_OUTCOME_UNKNOWN"});
        continue;
      }
      // Poll active *known* run IDs even when other pages require attention.
      for(const page of (job.pages||[]).filter(p=>p.state==="submitted")
        .slice(0,MAX_ACTIVE_PAGES_PER_DOCUMENT))await poll(job,page);
      // Do not dispatch new paid work for paused or attention-required jobs.
      if(job.state==="running"){
        const claims=[];
        for(let n=0;n<MAX_ACTIVE_PAGES_PER_DOCUMENT;n++){
          const selection=await claim(job.jobId);
          if(!selection)break;
          claims.push(selection);
        }
        // Every claim reserves budget transactionally before any provider call.
        await Promise.all(claims.map(selection=>dispatch(job.jobId,selection)));
      }
      // The sweep heartbeat rotates idle running/attention jobs; without it
      // a long-lived provider wait can starve newer jobs behind limit(max).
      await parentRef(job.jobId).update({updatedAt:time()});
    }
    return {visited};
  }
  return Object.freeze({start,list,status,getPage,image,retryFigure,reviewPage,prepared,reconcile,retryPage,retryDocument,resumeBudget,sweep});
}
