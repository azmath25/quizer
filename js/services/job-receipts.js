import {getSession} from "../firebase-client.js";
import {go} from "../core/router.js";
import {toast} from "../components/ui.js";
const key=()=>{const uid=getSession().user?.uid;return uid?"mathquiz.job-receipts.v1."+encodeURIComponent(uid):null;};
export function readJobReceipts(){
  try {const k=key();return k?(JSON.parse(localStorage.getItem(k)||"[]")||[]):[];}catch{return [];}
}
export function rememberJob(jobId,label="Job"){
  if(typeof jobId!=="string"||!jobId)throw Error("No server job ID was returned.");
  const k=key();
  if(k)try{localStorage.setItem(k,JSON.stringify([{jobId,label,at:Date.now()},...readJobReceipts().filter(x=>x.jobId!==jobId)].slice(0,100)));}catch{}
}
export function announceJob(jobId,label="Job"){
  rememberJob(jobId,label);
  toast(label+" — job created. You can continue working.",{label:"View jobs",onAction:()=>go("activity.html#jobs"),timeout:10000});
}
