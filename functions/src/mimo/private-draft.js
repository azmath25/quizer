import {setTimeout as delay} from "node:timers/promises";
import {finalCheck} from "./quiz-review.js";
import {reconcile} from "./document-quality.js";
// D14, D16, D19–21, J11. Only existing Quizer operations can reserve
// assets or create quizzes. A worker can restart after any external write.
import {createHash,randomUUID} from "node:crypto";
import {DEFAULT_SETTINGS} from "../../shared/schema.js";
import {preparePrivateExtractionDraft,recoverLabeledQuestion} from "../../shared/mimo-extraction.js";
import {buildApprovedImportRecords} from "../../shared/ai-reviewed-import-core.js";
import {planImportBatches} from "../../shared/import-batches.js";
import {latexDiagnostics} from "../../shared/latex-quality.js";
import {authorizeExtractionRole} from "./extraction.js";

const digest=x=>createHash("sha256").update(x).digest("hex");
const review=()=>{throw Object.assign(Error("Source requires review"),{review:true});};
const pending=draftStatus=>({draftStatus});
const aliases=text=>[...new Set([...text.matchAll(/\\includegraphics(?:\[[^\]]*\])?\s*\{([^}]+)\}/g)].map(m=>m[1].trim()))];

export async function convertPages(rows,title,bind,{allowManual=false}={}){
  const splitPages=new Set(rows.filter(r=>r.page.questions.some(q=>q.continuation!=="complete"))
    .map(r=>r.page.source.page_number));
  rows=reconcile(rows,review).map(row=>({...row,page:{...row.page,
    questions:row.page.questions.map(recoverLabeledQuestion)}}));
  const qualityIssues=[];
  const keys=new Map(),counts=new Map(),pages=[];
  for(const {page,answerKey} of rows){
    for(const [n,v] of Object.entries(answerKey||{}))
      keys.set(n,keys.has(n)&&keys.get(n)!==v?null:v);
    for(const q of page.questions){
      counts.set(q.printed_number,(counts.get(q.printed_number)||0)+1);
      if(q.continuation!=="complete"||[q.statement_latex,...q.options.map(o=>o.latex),q.answer||""]
        .some(v=>latexDiagnostics(v).length))review();
    }
  }
  let waiting=false,position=0;
  const missingFigures=[];
  for(const {page,figures,hasReconstruction} of rows){
    const edits=[];
    const draftPage={...page,questions:[...page.questions]};
    pages.push({page:draftPage,edits});
    for(const [i,q] of page.questions.entries()){
      position++;
      const patch={edits:{},figure_assets:{}};
      edits.push(patch);
      const answer=keys.get(q.printed_number);
      if(q.question_type==="multiple_choice"&&counts.get(q.printed_number)===1&&answer&&q.options.some(o=>o.label===answer)){
        if(q.answer&&q.answer!==answer)review();
        if(!q.answer)patch.edits.answer=answer;
      }
      const reasons=[...q.review_reasons];
      if(q.question_type==="multiple_choice"&&q.answer===null&&!patch.edits.answer){
        if(!allowManual&&!splitPages.has(page.source.page_number))review();
        if(keys.has(q.printed_number)||counts.get(q.printed_number)!==1)review();
        reasons.unshift("No answer key. Choices retained for manual grading.");
      }
      if(q.uncertain_spans.length)reasons.push("Uncertain transcription.");
      if(counts.get(q.printed_number)>1)reasons.push("Repeated question number. Check the answer key.");
      if(keys.has(q.printed_number)&&!answer)reasons.push("Missing or conflicting answer key.");
      if(q.review_required&&!reasons.length)reasons.push("Compare with the original page.");
      if(reasons.length)qualityIssues.push({position,page:page.source.page_number,reason:reasons.join(" ").slice(0,500)});
      if(!q.has_figure)continue;
      const names=aliases([q.statement_latex,...q.options.map(o=>o.latex)].join("\n"));
      let matches=figures?.filter(f=>f.question_index===i+1);
      if(!matches&&hasReconstruction&&page.questions.filter(x=>x.has_figure).length===1&&names.length<=1)
        matches=[{alias:names[0]||"figure.png",status:"completed"}];
      const good=(matches||[]).filter(f=>f.status==="completed");
      const missing=names.filter(name=>!good.some(f=>f.alias===name));
      if(!good.length||missing.length){
        const markMissing=value=>value.replace(/\\includegraphics(?:\[[^\]]*\])?\s*\{([^}]+)\}/g,
          (all,key)=>missing.includes(key.trim())?"[Diagram required]":all).trim();
        const text=markMissing(draftPage.questions[i].statement_latex);
        const options=draftPage.questions[i].options.map(o=>({...o,latex:markMissing(o.latex)}));
        draftPage.questions[i]={...draftPage.questions[i],options,statement_latex:missing.length?text:text+"\n[Diagram required]",
          ...(!good.length?{has_figure:false,figure_description:null,diagram_requires_reconstruction:false}:{})};
        missingFigures.push({position,page:page.source.page_number,printed:q.printed_number,
          description:(q.figure_description||text).slice(0,240),...(names.length>1?{missing}: {})});
      }
      matches=good;
      for(const f of matches){
        const asset=await bind(page.source.page_number,f);
        if(!asset){waiting=true;continue;}
        patch.figure_assets[f.alias]=asset;
        if(!names.includes(f.alias))patch.edits.statement_latex=(patch.edits.statement_latex??draftPage.questions[i].statement_latex)+"\n\\includegraphics{"+f.alias+"}";
      }
    }
  }
  if(waiting)return null;
  try{return {...preparePrivateExtractionDraft(pages,{title}),...(qualityIssues.length?{qualityIssues}:{}),missingFigures};}catch{review();}
}

export async function advanceDraft(job,{db,dispatch,batch,storage,account,onTransfer,waitForSource}){
  const partial=job.partialPages?.length&&job.omittedPages?.length;
  if(job.target!=="quiz"||(!partial&&job.state!=="ready_review")||job.removed||!job.autoDraft||!job.pages?.length)review();
  const user=await account(job.uid);
  if(user.disabled||user.uid!==job.uid||!user.emailVerified)review();
  const auth={uid:user.uid,token:{email_verified:true,email:user.email||""}};
  await authorizeExtractionRole(db,auth);
  const call=async(action,payload,key)=>(await dispatch(auth,{apiVersion:2,action,...payload,
    ...(key?{requestId:"draft_"+digest(JSON.stringify([job.uid,job.jobId,action,key]))}:{})})).data;
  if(job.importJobId){
    const receipt=await call("getJob",{jobId:job.importJobId});
    if(receipt.status==="succeeded"&&receipt.result?.quizId)
      return {draftStatus:"ready",quizId:receipt.result.quizId};
    if(["failed","cancelled"].includes(receipt.status))return pending("import_failed");
    return pending("saving");
  }
  const baseTitle=job.fileName.replace(/\.[^.]+$/,"").replace(/[^\p{L}\p{N} ._-]/gu," ").trim().slice(0,120)||"Imported mathematics quiz";
  const title=partial?("Partial "+baseTitle).slice(0,120):baseTitle;
  const ordered=job.pages.filter(p=>!partial||job.partialPages.includes(p.number)).sort((a,b)=>a.number-b.number);
  if(partial&&ordered.length!==job.partialPages.length)review();
  const rows=[];
  for(let i=0;i<ordered.length;i+=10){
    const group=ordered.slice(i,i+10);
    const snaps=await db.getAll(...group.map(p=>db.doc("mimoBatchPages/"+digest(job.jobId+":"+p.number))));
    for(const [k,snap] of snaps.entries()){
      const r=snap.data(),p=group[k];
      if(p.state!=="completed"||r?.uid!==job.uid||r.jobId!==job.jobId||r.page?.source?.page_number!==p.number)review();
      rows.push({...r,hasReconstruction:p.hasReconstruction});
    }
  }
  let transfers=0;
  async function asset(key,name,kind,load){
    const requestKey=digest(JSON.stringify([job.uid,job.jobId,key]));
    const checkpoint=db.doc("mimoBatchJobs/"+job.jobId+"/transfers/"+requestKey);
    let saved=(await checkpoint.get()).data();
    if(!saved){
      if(transfers++>=6)return null;
      const bytes=await load(),contentType=kind==="image"?"image/png":"text/plain";
      const {assetId,stagingPath}=await call("createAssetUpload",{kind,name,contentType,expectedBytes:bytes.length},key);
      const ref=db.doc("assets/"+assetId);
      const row=(await ref.get()).data();
      if(row?.ownerId!==job.uid||row.kind!==kind)review();
      if(row.status==="awaiting_upload"){
        const file=storage.file(stagingPath);
        try{await file.save(bytes,{resumable:false,contentType,preconditionOpts:{ifGenerationMatch:0}});}
        catch(e){if(Number(e.code)!==412)throw e;}
        await call("finalizeAssetUpload",{assetId},key);
      }
      saved={assetId};
      await checkpoint.set(saved);
      onTransfer?.();
    }
    const ref=db.doc("assets/"+saved.assetId);
    let row=(await ref.get()).data();
    // Validation of the small TeX source typically finishes just after
    // finalize. Recheck the same asset briefly before yielding a whole sweep.
    if(kind==="source"&&waitForSource){
      for(const ms of [500,1000,2000]){
        if(row?.status!=="processing"||row.ownerId!==job.uid||row.kind!==kind)break;
        await waitForSource(ms);
        row=(await ref.get()).data();
      }
    }
    if(row?.ownerId!==job.uid||row.kind!==kind||!["processing","ready"].includes(row.status))review();
    return row.status==="ready"?saved.assetId:null;
  }
  const prepared=await convertPages(rows,title,(n,f)=>asset([n,f.alias],f.alias,"image",async()=>{
    const image=await batch.image({auth,data:{jobId:job.jobId,pageNumber:n,...(f.index==null?{}:{figureIndex:f.index})}});
    return Buffer.from(image.base64,"base64");
  }),{allowManual:job.workflowId==="qnext_document_page"&&job.workflowVersion===2});
  if(!prepared)return pending("figures");
  const {missingFigures,qualityIssues=[],...approved}=prepared;
  const records=buildApprovedImportRecords(approved,{title});
  const sourceAssetId=await asset("source","extraction.tex","source",async()=>Buffer.from(prepared.latex));
  if(!sourceAssetId)return pending("source");
  const sourceFingerprint=digest(JSON.stringify([prepared.latex,records]));
  const {jobId}=await call("createImportJob",{name:title,sourceAssetId,sourceFingerprint,
    itemCount:records.length,bankOnly:false,background:true},"create");
  for(const [batchIndex,chunk] of planImportBatches(records).entries())
    await call("stageImportBatch",{jobId,batchIndex,records:chunk},["stage",batchIndex]);
  await call("sealImportJob",{jobId,title,description:partial?"Partial draft. Omitted source pages "+job.omittedPages.join(", ")+". Check before publishing.":"AI-generated private draft. Check questions and answers before publishing.",
    settings:DEFAULT_SETTINGS,order:records.map(r=>r.importItemKey)},"seal");
  return {draftStatus:"saving",importJobId:jobId,qualityIssues,missingFigures};
}

export async function sweepDrafts(deps){
  const {db}=deps;
  const due=await db.collection("mimoBatchJobs").where("draftNextAt",">",0).where("draftNextAt","<=",Date.now()).limit(3).get();
  await Promise.all(due.docs.map(async doc=>{
    const ref=doc.ref,lease=randomUUID();
    const job=await db.runTransaction(async tx=>{
      const row=(await tx.get(ref)).data();
      if(!Number.isFinite(row?.draftNextAt)||row.draftNextAt>Date.now())return null;
      if(row.removed||(row.quizId&&!["pending","running"].includes(row.finalCheck?.status))){
        tx.update(ref,{draftLease:null,draftNextAt:null});
        return null;
      }
      tx.update(ref,{draftLease:lease,draftNextAt:Date.now()+180000});
      return row;
    });
    if(!job)return;
    if(job.quizId){
      let check;
      try{
        check=process.env.QUIZER_MIMO_FINAL_REVIEW==="true"?await finalCheck(job,deps):{status:"skipped"};
      }catch(error){
        check=job.finalCheck.runId&&job.finalCheck.polls<15&&["MIMO_OUTCOME_UNKNOWN","MIMO_RATE_LIMITED","MIMO_UPSTREAM_UNAVAILABLE"].includes(error.code)?
          {...job.finalCheck,polls:job.finalCheck.polls+1}:{status:error.message==="DRAFT_SELECTION_LIMIT"?"too_large":"unavailable"};
      }
      await db.runTransaction(async tx=>{
        const current=(await tx.get(ref)).data();
        if(current?.draftLease!==lease||current.removed)return;
        tx.update(ref,{finalCheck:check,draftLease:null,draftNextAt:check.status==="running"?Date.now()+15000:null});
      });
      return;
    }
    let patch,transferred=false;
    try{patch={...await advanceDraft(job,{waitForSource:delay,...deps,onTransfer:()=>{transferred=true;}}),draftErrors:0};}
    catch(error){
      const draftErrors=(job.draftErrors||0)+1;
      patch={draftErrors,draftStatus:error.review?"review":draftErrors>=5?"blocked":"retrying"};
    }
    // Waiting for an unchanged asset is not progress. Bound these retries
    // without cancelling a sealed import or resetting its idempotency keys.
    patch.draftProgressAt=transferred||job.draftStatus!==patch.draftStatus?
      Date.now():job.draftProgressAt||Date.now();
    if(["figures","source"].includes(patch.draftStatus)&&Date.now()-patch.draftProgressAt>600000)
      patch.draftStatus="blocked";
    const queued=patch.draftStatus==="ready"&&patch.quizId&&process.env.QUIZER_MIMO_FINAL_REVIEW==="true";
    if(queued)patch.finalCheck={status:"pending"};
    const done=!queued&&["ready","review","import_failed","blocked"].includes(patch.draftStatus);
    await db.runTransaction(async tx=>{
      if((await tx.get(ref)).data()?.draftLease!==lease)return;
      tx.update(ref,{...patch,draftLease:null,draftNextAt:done?null:Date.now()+30000,updatedAt:new Date().toISOString()});
    });
  }));
}
