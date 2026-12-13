/**
 * Save only teacher-reviewed canonical extraction through Quizer's existing
 * authenticated/idempotent quiz import ledger. Never publish a quiz.
 */
import {api} from "./api.js";
import {rememberJob} from "./job-receipts.js";
import {uploadAsset} from "./assets.js";
import {getSession} from "../firebase-client.js";
import {DEFAULT_SETTINGS} from "../../shared/schema.js";
import {sourceDigest,planImportBatches,missingImportRecords} from "./import-resume.js";
import {buildApprovedImportRecords} from "./ai-reviewed-import-core.js";

const recoveryKey=(uid,src,target)=>"mathquiz.ai.reviewed-import."+uid+"."+src+"."+target;
const safeRecord=value=>value&&typeof value==="object"&&
  /^[a-zA-Z0-9_-]{1,128}$/.test(value.jobId||"")&&
  /^[a-zA-Z0-9_-]{1,128}$/.test(value.sourceAssetId||"")&&
  /^[0-9a-f]{64}$/.test(value.fingerprint||"");

// Reopen the same saved quiz rather than uploading its pictures and importing
// its questions again. This receipt is only a hint; the authenticated server
// must confirm the owner, source fingerprint and final result.
export async function existingExtractionDraft(sourceJobId){
  const uid=getSession().user?.uid;
  if(!uid||!/^[a-f0-9]{64}$/.test(sourceJobId||""))return null;
  let saved;
  try{saved=JSON.parse(localStorage.getItem(recoveryKey(uid,sourceJobId,"quiz"))||"null");}catch{return null;}
  if(!safeRecord(saved))return null;
  const checkpoint=await api("getImportCheckpoint",{jobId:saved.jobId});
  if(getSession().user?.uid!==uid)throw Error("Account changed.");
  if(checkpoint.sourceFingerprint!==saved.fingerprint||checkpoint.sourceAssetId!==saved.sourceAssetId||checkpoint.bankOnly!==false)
    throw Error("Saved quiz receipt does not match this document.");
  if(checkpoint.status==="succeeded"&&checkpoint.result?.quizId)return {quizId:checkpoint.result.quizId};
  if(checkpoint.background&&["queued","running","failed"].includes(checkpoint.status))return {jobId:saved.jobId,background:true,status:checkpoint.status};
  return null;
}

export async function importApprovedExtraction(prepared,{
  title="Reviewed mathematics extraction",sourceJobId,target="quiz",
  visibility="private",onProgress=()=>{},
}={}){
  const actor=getSession();
  if(!actor?.user?.uid||!actor.roleResolved||actor.accountStatus!=="active"||
      !(actor.capabilities?.teach||actor.capabilities?.admin))
    throw Error("Verified teacher access required.");
  if(!/^[a-f0-9]{64}$/.test(sourceJobId||""))throw Error("Invalid source job.");
  const checkActor=()=>{if(getSession().epoch!==actor.epoch||getSession().user?.uid!==actor.user.uid)throw Error("Account changed; reopen the review.");};
  const records=buildApprovedImportRecords(prepared,{title,target,visibility});
  const provisional=prepared.schema==="quizer.private_extraction_draft.v1";
  const description=provisional?"AI-generated private draft — check questions and answers before publishing.":"Imported from teacher-reviewed Mimo extraction";
  if(typeof prepared.latex!=="string"||!prepared.latex.trim())
    throw Error("Missing verified LaTeX source.");
  const fingerprint=await sourceDigest(JSON.stringify([prepared.latex,records.map(r=>({content:r.content,grading:r.grading}))]));
  const checkpointKey=recoveryKey(actor.user.uid,sourceJobId,target);
  let recovery=null;
  try {
    const saved=JSON.parse(localStorage.getItem(checkpointKey)||"null");
    if(safeRecord(saved)&&saved.fingerprint===fingerprint)recovery=saved;
  }catch{}
  // Stable per source+teacher+approved-content import intent. A corrected
  // review produces a NEW fingerprint and cannot mutate an older receipt.
  const nonce="aireview_bg_"+(await sourceDigest(JSON.stringify([
    actor.user.uid,sourceJobId,target,fingerprint,visibility,
  ]))).slice(0,45);
  if(!recovery){
    onProgress("Uploading approved source to your private Quizer assets");
    const sourceFile=new File([prepared.latex],"reviewed-ai-extraction.tex",{
      type:"text/plain;charset=utf-8",
    });
    const sourceAssetId=await uploadAsset(sourceFile,(progress)=>
      onProgress("Source: "+progress.stage),"source");
    checkActor();const created=await api("createImportJob",{
      name:title,sourceAssetId,itemCount:records.length,
      bankOnly:target==="bank",sourceFingerprint:fingerprint,background:true,
    },nonce);
    recovery={jobId:created.jobId,sourceAssetId,fingerprint};
    try{localStorage.setItem(checkpointKey,JSON.stringify(recovery));}catch{}
  }
  checkActor();let checkpoint=await api("getImportCheckpoint",{jobId:recovery.jobId});
  if(checkpoint.status==="cancelled"&&checkpoint.background&&checkpoint.sealed===false&&checkpoint.sourceFingerprint===fingerprint&&checkpoint.sourceAssetId===recovery.sourceAssetId&&checkpoint.itemCount===records.length&&checkpoint.bankOnly===(target==="bank")){
    // Deterministic new intent: an ambiguous response must not create multiple replacement jobs.
    const restart=nonce+"_r_"+(await sourceDigest(recovery.jobId)).slice(0,24);
    checkActor();const created=await api("createImportJob",{name:title,sourceAssetId:recovery.sourceAssetId,itemCount:records.length,bankOnly:target==="bank",sourceFingerprint:fingerprint,background:true},restart);
    recovery={...recovery,jobId:created.jobId};try{localStorage.setItem(checkpointKey,JSON.stringify(recovery));}catch{}
    checkpoint=await api("getImportCheckpoint",{jobId:recovery.jobId});
  }
  checkActor();rememberJob(recovery.jobId,"Reviewed document import","ai.html?artifact="+sourceJobId);
  if(checkpoint.sourceFingerprint!==fingerprint||checkpoint.itemCount!==records.length||
      checkpoint.bankOnly!==(target==="bank")||
      checkpoint.sourceAssetId!==recovery.sourceAssetId)
    throw Error("Import checkpoint does not match approved source.");
  if(checkpoint.status==="succeeded"){
    // Retain the confirmed receipt across page reloads and repeat clicks.
    // No private question text or secret is stored in browser storage.
    return checkpoint.result;
  }
  if(checkpoint.background===true){
    if(["queued","running","failed"].includes(checkpoint.status))
      return {jobId:recovery.jobId,background:true,status:checkpoint.status};
    if(checkpoint.status!=="staging")throw Error("Existing import requires manual reconciliation.");
    const batches=planImportBatches(records);
    for(let i=0;i<batches.length;i++){
      const group=batches[i];
      const requestId="aireview_stage_"+(await sourceDigest(JSON.stringify([recovery.jobId,i,group]))).slice(0,40);
      checkActor();await api("stageImportBatch",{jobId:recovery.jobId,batchIndex:i,records:group},requestId);
      onProgress("Accepted input "+(i+1)+" of "+batches.length);
    }
    const finish={jobId:recovery.jobId,title,description,
      settings:DEFAULT_SETTINGS,order:records.map(x=>x.importItemKey)};
    const sealId="aireview_seal_"+(await sourceDigest(JSON.stringify(finish))).slice(0,40);
    checkActor();await api("sealImportJob",finish,sealId);
    return {jobId:recovery.jobId,background:true,status:"queued"};
  }
  if(checkpoint.status!=="running")throw Error("Existing import requires manual reconciliation.");
  const remaining=missingImportRecords(records,checkpoint.processedKeys);
  for(const group of remaining.length?planImportBatches(remaining):[]){
    const requestId="aireview_batch_"+(await sourceDigest(JSON.stringify([
      recovery.jobId,group,
    ]))).slice(0,45);
    const result=await api("importProblemBatch",{
      jobId:recovery.jobId,records:group,
    },requestId);
    onProgress("Imported "+result.processed+" of "+records.length+" approved problems");
  }
  const confirmed=await api("getImportCheckpoint",{jobId:recovery.jobId});
  if(confirmed.processed!==records.length||
      missingImportRecords(records,confirmed.processedKeys).length)
    throw Error("Import incomplete; reopen this job and resume.");
  const result=await api("finishImportJob",{
    jobId:recovery.jobId,title,description,
    settings:DEFAULT_SETTINGS,order:records.map(x=>x.importItemKey),
  });
  // Keep the job receipt to reopen it idempotently on this device.
  return result;
}
