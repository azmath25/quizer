import {api} from "../services/api.js";
import {readJobReceipts} from "../services/job-receipts.js";
import {e,empty,loading,badge,date,linkButton,busy,message} from "./ui.js";
const labels={publish_quiz:"Publish quiz",duplicate_quiz:"Duplicate quiz",export_backup:"Quiz backup",export_results:"Results export",finalize_asset:"Process image",import:"Quiz import",grade_attempt:"Grade attempt"};
export async function mountJobs(root,{valid=()=>true}={}){
  root.innerHTML='<div class="section-head"><h2>Processing jobs</h2><button type="button" class="button secondary small" data-refresh-jobs>Refresh</button></div><div data-job-list></div>';
  const list=root.querySelector("[data-job-list]");
  let generation=0;
  async function load(){
    const stamp=++generation;
    const current=()=>valid()&&generation===stamp&&list.isConnected;
    list.innerHTML=loading("Loading jobs…");
    let rows=[],fallback=false;
    try{rows=(await api("listMyJobs",{limit:50})).items||[];}
    catch{
      // Compatibility while the new owner-scoped endpoint is being deployed.
      // IDs are receipts only; the current user's server authorization is
      // rechecked on every getJob call, never trusted from local storage.
      fallback=true;
      const receipts=readJobReceipts().slice(0,20);
      const results=await Promise.allSettled(receipts.map(x=>api("getJob",{jobId:x.jobId}).then(j=>({...j,label:x.label}))));
      rows=results.filter(x=>x.status==="fulfilled").map(x=>x.value);
    }
    if(!current())return;
    list.innerHTML=(fallback?'<p class="muted small">Showing recent job receipts from this browser. Full history requires the updated server.</p>':"")+(rows.length?rows.map(j=>{
      const id=j.jobId||j.id,stage=j.progress?.stage||j.status;
      const progress=j.progress?.total>0?j.progress.processed+" / "+j.progress.total:"";
      const kind=j.kind||"",exported=kind.startsWith("export")&&j.status==="succeeded";
      return '<div class="list-row"><div class="row-main"><h3>'+e(j.label||labels[kind]||kind.replaceAll("_"," ")||"Processing job")+'</h3><p>'+e(stage)+(progress?" · "+e(progress):"")+" · "+date(j.updatedAt)+'</p></div><div class="actions">'+badge(j.status,j.status==="succeeded"?"green":j.status==="failed"?"amber":"")+
      (exported?'<button type="button" class="button secondary small" data-job-export="'+e(id)+'">Download</button>':"")+
      (j.status==="failed"&&(kind!=="import"||j.background===true)?'<button type="button" class="button secondary small" data-job-retry="'+e(id)+'">Retry</button>':"")+
      (j.status==="succeeded"&&j.result?.quizId?linkButton("Open quiz","quiz-manage.html?id="+encodeURIComponent(j.result.quizId),"secondary"):"")+
      '</div></div>';
    }).join(""):empty("No processing jobs yet","New publication and export jobs will appear here."));
    for(const b of list.querySelectorAll("[data-job-export]"))b.onclick=()=>busy(b,async()=>{
      const f=await api("getExportLink",{jobId:b.dataset.jobExport});
      if(!current())return;
      const a=document.createElement("a");a.href=f.url;a.download=f.filename;a.rel="noreferrer";a.textContent="Download "+f.filename;b.replaceWith(a);
    },root);
    for(const b of list.querySelectorAll("[data-job-retry]"))b.onclick=()=>busy(b,async()=>{
      await api("retryJob",{jobId:b.dataset.jobRetry});if(current())await load();
    },root);
  }
  root.querySelector("[data-refresh-jobs]").onclick=()=>void load().catch(err=>message(root,err.message));
  await load();
}
