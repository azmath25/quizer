// D14, D16, D19–21, J11. Only existing Quizer operations can reserve
// assets or create quizzes. A worker can restart after any external write.
import {createHash,randomUUID} from "node:crypto";
import {DEFAULT_SETTINGS} from "../../shared/schema.js";
import {preparePrivateExtractionDraft} from "../../shared/mimo-extraction.js";
import {buildApprovedImportRecords} from "../../shared/ai-reviewed-import-core.js";
import {planImportBatches} from "../../shared/import-batches.js";
import {latexDiagnostics} from "../../shared/latex-quality.js";
import {authorizeExtractionRole} from "./extraction.js";

const digest=x=>createHash("sha256").update(x).digest("hex");
const review=()=>{throw Object.assign(Error("Source requires review"),{review:true});};
const pending=draftStatus=>({draftStatus});
const aliases=text=>[...new Set([...text.matchAll(/\\includegraphics(?:\[[^\]]*\])?\s*\{([^}]+)\}/g)].map(m=>m[1].trim()))];

export async function convertPages(rows,title,bind){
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
      if(!q.has_figure)continue;
      const names=aliases(q.statement_latex);
      let matches=figures?.filter(f=>f.question_index===i+1);
      if(!matches&&hasReconstruction&&page.questions.filter(x=>x.has_figure).length===1&&names.length<=1)
        matches=[{alias:names[0]||"figure.png",status:"completed"}];
      if((!matches?.length||matches.every(f=>f.status==="failed"))&&names.length<=1&&(matches?.length||0)<=1){
        // Preserve the trusted extraction for review. Only the private copy has a placeholder.
        const text=q.statement_latex.replace(/\\includegraphics(?:\[[^\]]*\])?\s*\{[^}]+\}/g,"").trim();
        draftPage.questions[i]={...q,statement_latex:text+"\n[Diagram required]",has_figure:false,
          figure_description:null,diagram_requires_reconstruction:false};
        missingFigures.push({position,page:page.source.page_number,printed:q.printed_number,
          description:(q.figure_description||text).slice(0,240)});
        continue;
      }
      if(!matches?.length||matches.some(f=>f.status!=="completed"))review();
      for(const f of matches){
        const asset=await bind(page.source.page_number,f);
        if(!asset){waiting=true;continue;}
        patch.figure_assets[f.alias]=asset;
        if(!names.includes(f.alias))patch.edits.statement_latex=(patch.edits.statement_latex??q.statement_latex)+"\n\\includegraphics{"+f.alias+"}";
      }
    }
  }
  if(waiting)return null;
  try{return {...preparePrivateExtractionDraft(pages,{title}),missingFigures};}catch{review();}
}

export async function advanceDraft(job,{db,dispatch,batch,storage,account}){
  if(job.target!=="quiz"||job.state!=="ready_review"||job.removed||!job.autoDraft||!job.pages?.length)review();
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
  const title=job.fileName.replace(/\.[^.]+$/,"").replace(/[^\p{L}\p{N} ._-]/gu," ").trim().slice(0,120)||"Imported mathematics quiz";
  const ordered=[...job.pages].sort((a,b)=>a.number-b.number);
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
    }
    const row=(await db.doc("assets/"+saved.assetId).get()).data();
    if(row?.ownerId!==job.uid||row.kind!==kind||!["processing","ready"].includes(row.status))review();
    return row.status==="ready"?saved.assetId:null;
  }
  const prepared=await convertPages(rows,title,(n,f)=>asset([n,f.alias],f.alias,"image",async()=>{
    const image=await batch.image({auth,data:{jobId:job.jobId,pageNumber:n,...(f.index==null?{}:{figureIndex:f.index})}});
    return Buffer.from(image.base64,"base64");
  }));
  if(!prepared)return pending("figures");
  const {missingFigures,...approved}=prepared;
  const records=buildApprovedImportRecords(approved,{title});
  const sourceAssetId=await asset("source","extraction.tex","source",async()=>Buffer.from(prepared.latex));
  if(!sourceAssetId)return pending("source");
  const sourceFingerprint=digest(JSON.stringify([prepared.latex,records]));
  const {jobId}=await call("createImportJob",{name:title,sourceAssetId,sourceFingerprint,
    itemCount:records.length,bankOnly:false,background:true},"create");
  for(const [batchIndex,chunk] of planImportBatches(records).entries())
    await call("stageImportBatch",{jobId,batchIndex,records:chunk},["stage",batchIndex]);
  await call("sealImportJob",{jobId,title,description:"AI-generated private draft. Check questions and answers before publishing.",
    settings:DEFAULT_SETTINGS,order:records.map(r=>r.importItemKey)},"seal");
  return {draftStatus:"saving",importJobId:jobId,missingFigures};
}

export async function sweepDrafts(deps){
  const {db}=deps;
  const due=await db.collection("mimoBatchJobs").where("draftNextAt",">",0).where("draftNextAt","<=",Date.now()).limit(3).get();
  await Promise.all(due.docs.map(async doc=>{
    const ref=doc.ref,lease=randomUUID();
    const job=await db.runTransaction(async tx=>{
      const row=(await tx.get(ref)).data();
      if(!Number.isFinite(row?.draftNextAt)||row.draftNextAt>Date.now()||row.quizId)return null;
      tx.update(ref,{draftLease:lease,draftNextAt:Date.now()+180000});
      return row;
    });
    if(!job)return;
    let patch;
    try{patch={...await advanceDraft(job,deps),draftErrors:0};}
    catch(error){
      const draftErrors=(job.draftErrors||0)+1;
      patch={draftErrors,draftStatus:error.review?"review":draftErrors>=5?"blocked":"retrying"};
    }
    const done=["ready","review","import_failed","blocked"].includes(patch.draftStatus);
    await db.runTransaction(async tx=>{
      if((await tx.get(ref)).data()?.draftLease!==lease)return;
      tx.update(ref,{...patch,draftLease:null,draftNextAt:done?null:Date.now()+30000,updatedAt:new Date().toISOString()});
    });
  }));
}
