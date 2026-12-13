import {getSession} from "../firebase-client.js";
import {go} from "../core/router.js";
import {toast} from "../components/ui.js";
const key=()=>{const uid=getSession().user?.uid;return uid?"mathquiz.job-receipts.v1."+encodeURIComponent(uid):null;};
export function readJobReceipts(){
  try {const k=key();return k?(JSON.parse(localStorage.getItem(k)||"[]")||[]):[];}catch{return [];}
}
export function rememberJob(jobId,label="Job",resumeUrl=null){
  if(typeof jobId!=="string"||!jobId)throw Error("No server job ID was returned.");
  const k=key();
  if(k)try{const old=readJobReceipts();const prior=old.find(x=>x.jobId===jobId);const url=resumeUrl||prior?.resumeUrl||null;const safeUrl=typeof url==="string"&&/^ai\.html\?artifact=[a-f0-9]{64}$/.test(url)?url:null;localStorage.setItem(k,JSON.stringify([{jobId,label,at:Date.now(),resumeUrl:safeUrl},...old.filter(x=>x.jobId!==jobId)].slice(0,100)));}catch{}
}
export function announceJob(jobId,label="Job"){
  rememberJob(jobId,label);
  toast(label+" — job created. You can continue working.",{label:"View jobs",onAction:()=>go("activity.html#jobs"),timeout:10000});
}
