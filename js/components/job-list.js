import {rowActionMenu,actionMenuOpen} from "./action-menu.js";
import {api} from "../services/api.js";
import {getSession} from "../firebase-client.js";
import {readJobReceipts} from "../services/job-receipts.js";
import {listMimoExtractions,listMimoBatches} from "../services/mimo-extraction.js";
import {e,empty,loading,badge,date,linkButton,busy,message} from "./ui.js";
const labels={publish_quiz:"Publish quiz",duplicate_quiz:"Duplicate quiz",export_backup:"Quiz backup",export_quiz:"Quiz backup",export_results:"Results export",finalize_asset:"Process image",import:"Quiz import",grade_attempt:"Grade attempt"};
const pending=new Set(["queued","running","submitted","accepted","pending","processing","staging"]);
const attention=new Set(["failed","attention","ready_review","budget_exhausted","unknown"]);
const normalized=j=>({...j,status:j.status||j.state||"queued"});
const MIMO_ENABLED=true;
export async function mountJobs(root,{valid=()=>true}={}){
  const epoch=getSession().epoch;
  root.innerHTML='<div class="section-head"><h2>Background activity</h2><button type="button" class="button secondary small" data-refresh-jobs>Refresh</button></div><div class="job-filter actions" role="group" aria-label="Filter jobs"><button class="button ghost small" data-job-filter="active">Active</button><button class="button ghost small" data-job-filter="attention">Needs attention</button><button class="button ghost small" data-job-filter="all">All</button><button class="button ghost small" data-job-filter="archived">Archived</button></div><p class="muted small" data-job-summary aria-live="polite"></p><div data-job-list></div><div class="actions" data-job-more></div>';
  const list=root.querySelector("[data-job-list]"),summary=root.querySelector("[data-job-summary]"),more=root.querySelector("[data-job-more]");
  const refresh=root.querySelector("[data-refresh-jobs]");
  let rows=[],filter="all",timer=null,flight=null,mimoFlight=null,cursor=null,issues=[],mimoIssues=[],disposed=false,loaded=false,mimoLoaded=false;
  const current=()=>!disposed&&valid()&&root.isConnected&&getSession().epoch===epoch;
  const stop=()=>{disposed=true;clearTimeout(timer);document.removeEventListener("visibilitychange",visibility);};
  function schedule(){
    clearTimeout(timer);
    if(!current()){stop();return;}
    if(!document.hidden&&rows.some(j=>pending.has(j.status)))timer=setTimeout(()=>void load(),15000);
  }
  function visibility(){if(!current()){stop();return;}if(document.hidden)clearTimeout(timer);else if(rows.some(j=>pending.has(j.status)))void load();}
  document.addEventListener("visibilitychange",visibility);
  function render(){
    if(!current()||actionMenuOpen())return;
    const active=rows.filter(j=>pending.has(j.status)).length,needs=rows.filter(j=>attention.has(j.status)).length;
    summary.textContent=active+" active · "+needs+" need attention"+([...issues,...mimoIssues].length?" · "+[...issues,...mimoIssues].join(" · "):"");
    for(const b of root.querySelectorAll("[data-job-filter]"))b.setAttribute("aria-pressed",String(b.dataset.jobFilter===filter));
    const receiptMap=new Map(readJobReceipts().map(x=>[x.jobId,x]));
    const visible=rows.filter(j=>!j.removed&&(filter==="archived"?j.archived===true:!j.archived&&(filter==="all"||(filter==="active"?pending.has(j.status):attention.has(j.status)))));
    list.innerHTML=visible.length?visible.map(j=>{
      const id=j.jobId||j.id,kind=j.kind||"",mimo=j.provider==="mimo";
      const hint=receiptMap.get(id)?.resumeUrl;
      const resume=MIMO_ENABLED&&typeof hint==="string"&&/^ai\.html\?artifact=[a-f0-9]{64}$/.test(hint)?hint:"upload.html"+(j.bankOnly?"?bank=1":"");
      const stage=j.status==="staging"?"Receiving input — keep upload tab open":j.progress?.stage||j.status, total=Number(j.progress?.total)||0, done=Math.max(0,Number(j.status==="staging"?j.stagedCount:j.progress?.processed)||0);
      const exported=kind.startsWith("export")&&j.status==="succeeded";
      const state=({unknown:"Status unavailable",staging:"Receiving input",ready_review:"Ready for review",attention:"Needs action",budget_exhausted:"Paused",succeeded:"Completed"})[j.status]||j.status;
      const title=j.fileName||j.label||labels[kind]||(mimo?"Document extraction":kind.replaceAll("_"," "))||"Processing job";
      return '<div class="list-row job-row"><div class="row-main"><h3>'+e(title)+'</h3><p>'+e(stage)+(j.updatedAt||j.createdAt?" · "+date(j.updatedAt||j.createdAt):"")+'</p>'+
      (total>0?'<div class="job-progress"><progress max="'+total+'" value="'+Math.min(done,total)+'" aria-label="Job progress"></progress><span>'+done+' / '+total+'</span></div>':"")+
      (j.error?'<p class="small danger-text">'+e(typeof j.error==="string"?j.error:j.error.message||"Job needs attention") +'</p>':"")+(id?'<p class="muted small">Job ID: <code>'+e(id)+'</code></p>':"")+
      '</div><div class="actions">'+badge(state,j.status==="succeeded"||j.status==="completed"?"green":attention.has(j.status)?"amber":"")+
      (mimo?linkButton("Open document","ai.html?artifact="+encodeURIComponent(id),"secondary"):"")+
      (!mimo&&exported?'<button type="button" class="button secondary small" data-job-export="'+e(id)+'">Download</button>':"")+
      (!mimo&&kind==="import"&&j.status==="staging"?linkButton("Reopen source",resume,"secondary"):"")+
      (!mimo&&j.status==="succeeded"&&j.result?.quizId?linkButton(kind==="import"?"Open draft":"Open quiz",(kind==="import"?"upload.html?id=":"quiz-manage.html?id=")+encodeURIComponent(j.result.quizId),"secondary"):"")+
      (!mimo?'<span data-quizer-job-actions="'+e(id)+'"></span>':"")+'</div></div>';
    }).join(""):empty("No matching jobs",loaded?"New jobs will appear here after submission.":"");
    more.innerHTML=cursor?'<button type="button" class="button secondary small" data-more-jobs>Load older Quizer jobs</button>':"";
    more.querySelector("button")?.addEventListener("click",()=>void load(true));
    for(const b of list.querySelectorAll("[data-job-export]"))b.onclick=()=>busy(b,async()=>{
      const f=await api("getExportLink",{jobId:b.dataset.jobExport});if(!current())return;
      const a=document.createElement("a");a.href=f.url;a.download=f.filename;a.rel="noreferrer";a.textContent="Download "+f.filename;b.replaceWith(a);
    },root);
    for(const host of list.querySelectorAll("[data-quizer-job-actions]")){
      const id=host.dataset.quizerJobActions,j=visible.find(row=>(row.jobId||row.id)===id&&row.provider!=="mimo");
      if(!j)continue;
      const actions=[];
      const update=async patch=>{const result=await api("updateMyJobVisibility",{jobId:id,...patch});Object.assign(j,result);if(current())await load();};
      if(j.status==="failed"&&(j.kind!=="import"||j.background))actions.push({label:"Retry",run:async()=>{await api("retryJob",{jobId:id});if(current())await load();}});
      if(j.canCancel===true||j.status==="failed"&&["publish_quiz","duplicate_quiz","import"].includes(j.kind)||j.kind==="import"&&j.status==="staging"&&j.background)actions.push({label:"Cancel",confirm:"Cancel this job? Completed content will be retained.",run:async()=>{await api("cancelJob",{jobId:id});if(current())await load();}});
      actions.push({label:j.archived?"Restore":"Archive",run:()=>update({archived:!j.archived})});
      if(["succeeded","failed","cancelled"].includes(j.status))actions.push({label:"Delete from list",danger:true,confirm:"Remove this job from your list? Its data will be retained.",run:()=>update({removed:true})});
      host.replaceWith(rowActionMenu({key:"quizer-job:"+id,label:"Job actions",actions,onError:error=>message(root,error.message)}));
    }
  }
  async function getQuizer(next){
    try{const page=await api("listMyJobs",{limit:50,...(next?{cursor:next}:{})});if(next)return page;const known=new Set((page.items||[]).map(j=>j.jobId||j.id));const receipts=readJobReceipts().filter(x=>!known.has(x.jobId)).slice(0,10);const extra=await Promise.allSettled(receipts.map(x=>api("getJob",{jobId:x.jobId}).then(j=>({...j,label:x.label}))));return {...page,items:[...(page.items||[]),...extra.filter(x=>x.status==="fulfilled").map(x=>x.value)]};}
    catch(err){
      // A failed list query must not hide the job IDs already issued to this user.
      if(next)throw err;
      const receipts=readJobReceipts().slice(0,10);
      const results=await Promise.allSettled(receipts.map(x=>api("getJob",{jobId:x.jobId}).then(j=>({...j,label:x.label}))));
      return {items:results.map((x,i)=>x.status==="fulfilled"?x.value:{jobId:receipts[i].jobId,label:receipts[i].label,status:"unknown",error:{message:"Status unavailable; refresh to retry."}}),fallback:true,issue:err.message};
    }
  }
  function sortAndRender(){rows.sort((a,b)=>String(b.updatedAt||b.createdAt||"").localeCompare(String(a.updatedAt||a.createdAt||"")));render();}
  function loadMimo(){
    if(!MIMO_ENABLED||!current()||mimoFlight)return;
    mimoFlight=Promise.allSettled([listMimoExtractions(),listMimoBatches()]).then(result=>{
      if(!current())return;mimoIssues=[];
      for(let i=0;i<2;i++){const kind=i===0?"single":"batch",r=result[i];if(r.status==="fulfilled"){rows=rows.filter(j=>!(j.provider==="mimo"&&j.kind===kind));rows.push(...(r.value.jobs||[]).map(j=>normalized({...j,provider:"mimo",kind})));}else mimoIssues.push(kind==="single"?"AI page jobs unavailable":"AI document jobs unavailable");}
      mimoLoaded=true;sortAndRender();
    }).catch(()=>{if(current()){mimoIssues=["AI jobs unavailable"];render();}}).finally(()=>{mimoFlight=null;if(current())schedule();});
  }
  function load(older=false){
    if(!current())return Promise.resolve();
    if(!older&&(!mimoLoaded||rows.some(j=>j.provider==="mimo"&&pending.has(j.status))))loadMimo();
    if(flight)return flight;
    clearTimeout(timer);
    const next=older?cursor:null;
    if(!loaded)list.innerHTML=loading("Loading jobs…");
    refresh.disabled=true;
    flight=(async()=>{
      // Paint Quizer jobs as soon as their own request finishes. Slow Mimo
      // services must not hold the publication history hostage.
      const [q]=await Promise.allSettled([getQuizer(next)]);
      if(!current())return;
      issues=[];
      if(q.status==="fulfilled"){
        const fresh=(q.value.items||[]).map(normalized);
        const byId=new Map(rows.filter(j=>j.provider!=="mimo").map(j=>[j.jobId||j.id,j]));
        fresh.forEach(j=>byId.set(j.jobId||j.id,j));
        rows=[...rows.filter(j=>j.provider==="mimo"),...byId.values()];
        if(older||!loaded||!cursor)cursor=q.value.nextCursor||null;
        if(q.value.fallback)issues.push("Recent browser receipts only: "+(q.value.issue||"Job list unavailable"));
      }else issues.push("Quizer jobs unavailable");
      loaded=true;sortAndRender();
    })().catch(err=>{if(current())message(root,err.message);}).finally(()=>{
      flight=null;if(current()){refresh.disabled=false;schedule();}else stop();
    });
    return flight;
  }
  for(const b of root.querySelectorAll("[data-job-filter]"))b.onclick=()=>{filter=b.dataset.jobFilter;render();};
  refresh.onclick=()=>{loadMimo();void load();};
  await load();
  return stop;
}
