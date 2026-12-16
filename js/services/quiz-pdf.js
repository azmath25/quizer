import {api} from "./api.js";
import {resolveImages} from "./assets.js";
import {getSession,getFirebaseServices} from "../firebase-client.js";
import {problemPreview,typeset,clearMath} from "../components/math-content.js";

// Only the authorized author API provides draft content. The browser print
// workflow works for teachers without exposing an arbitrary TeX compiler.
export async function openQuizPdf(quizId){
  const epoch=getSession().epoch;
  const previous=document.querySelector(".quizer-print-dialog");
  if(previous){previous.focus();return;}
  const sheet=document.createElement("section");sheet.className="quizer-print-dialog";
  sheet.tabIndex=-1;sheet.setAttribute("aria-label","Quiz PDF preview");
  const controls=document.createElement("div");controls.className="quizer-print-controls";
  const close=document.createElement("button");close.className="button secondary";close.textContent="Close";
  const print=document.createElement("button");print.className="button primary";print.textContent="Download PDF";print.disabled=true;
  const fallback=document.createElement("button");fallback.className="button secondary";fallback.textContent="Print / Save as PDF";fallback.hidden=true;
  const state=document.createElement("span");state.setAttribute("role","status");state.textContent="Loading saved quiz…";
  const content=document.createElement("article");content.className="quizer-print-content";
  const preview=document.createElement("button");preview.className="button secondary";preview.textContent="Preview";preview.disabled=true;
  controls.append(close,state,print,preview,fallback);sheet.append(controls,content);document.body.append(sheet);
  const css=document.createElement("style");
  css.textContent=".quizer-print-dialog{position:fixed;inset:0;z-index:100000;overflow:auto;background:var(--surface,#fff);color:var(--text,#111)}.quizer-print-controls{position:sticky;top:0;z-index:1;display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:14px 20px;border-bottom:1px solid var(--border,#ddd);background:var(--surface,#fff)}.quizer-print-controls span{flex:1;min-width:120px}.quizer-print-content{max-width:820px;margin:24px auto;padding:24px;color:#111;background:#fff}.quizer-print-content .preview-question{break-inside:avoid;padding:14px 0;border:0;border-bottom:1px solid #ddd}.quizer-print-content img{max-width:100%;max-height:300px;object-fit:contain}.quizer-print-content .answer-key{display:none}@media(max-width:600px){.quizer-print-content{padding:12px;margin:0}.quizer-print-controls{padding:9px}}@media print{body>*:not(.quizer-print-dialog){display:none!important}html,body{height:auto!important;overflow:visible!important;background:white!important}.quizer-print-dialog{position:static!important;overflow:visible!important;height:auto!important;color:black!important;background:white!important}.quizer-print-controls{display:none!important}.quizer-print-content{margin:0!important;padding:0!important;max-width:none!important}.quizer-print-content .preview-question{break-inside:avoid;box-shadow:none!important}.quizer-print-content .problem-image{break-inside:avoid}@page{size:A4;margin:15mm}}";
  document.head.append(css);
  let pdfUrl=null;
  const dispose=()=>{if(pdfUrl){const old=pdfUrl;pdfUrl=null;setTimeout(()=>URL.revokeObjectURL(old),30000);}clearMath(content);sheet.remove();css.remove();document.removeEventListener("session-cleared",dispose);};
  close.onclick=dispose;document.addEventListener("session-cleared",dispose,{once:true});
  const current=()=>sheet.isConnected&&getSession().epoch===epoch;
  fallback.onclick=()=>{if(current())window.print();};
  sheet.focus();
  try{
    const {draft}=await api("getQuizDraft",{quizId});
    if(!current())return;
    const ids=draft.itemOrder;
    if(!ids.length)throw Error("Add problems to the saved draft first.");
    const heading=document.createElement("h1");heading.textContent=draft.title||"Quiz";
    const placeholder=document.createElement("p");placeholder.textContent=`Preparing ${ids.length} saved questions…`;
    content.replaceChildren(heading,placeholder);
    preview.onclick=async()=>{
      if(!current()||preview.disabled)return;
      preview.disabled=true;print.disabled=true;
      const previousLabel=preview.textContent;preview.textContent="Preparing preview…";
      try{
        const rows=[];
        for(let i=0;i<ids.length;i+=40){
          const pages=[];for(let j=i;j<Math.min(i+40,ids.length);j+=20)pages.push(api("getQuizDraftItems",{quizId,itemIds:ids.slice(j,j+20)}));
          for(const page of await Promise.all(pages))rows.push(...page.items);
          if(!current())return;
          state.textContent="Loaded "+rows.length+" / "+ids.length+" problems";
        }
        const fresh=await api("getQuizDraft",{quizId});
        if(!current())return;
        if(fresh.draft.version!==draft.version||rows.length!==ids.length||rows.some((row,i)=>row.itemId!==ids[i]))throw Error("Draft changed while preparing the PDF. Close and reopen.");
        const bindings={};for(const row of rows)for(const id of Object.values(row.content.questionAssetBindings||{}))bindings[id]=id;
        const urls=await resolveImages(bindings,{kind:"quiz_draft",id:quizId});
        if(!current())return;
        const questions=document.createElement("div");
        questions.innerHTML=rows.map((row,i)=>problemPreview(row.content,null,Object.fromEntries(Object.entries(row.content.questionAssetBindings||{}).map(([alias,id])=>[alias,urls[id]])),i,row.points)).join("");
        clearMath(content);content.replaceChildren(heading,questions);
        const images=[...questions.querySelectorAll("img")];for(const img of images)img.loading="eager";
        state.textContent="Preparing mathematics and diagrams…";
        await Promise.all([typeset(content,{strict:true}),...images.map(img=>Promise.race([img.decode(),new Promise((_,reject)=>setTimeout(()=>reject(Error("Diagram loading timed out.")),20000))]))]);
        if(!current())return;
        if(questions.querySelector(".missing-image"))throw Error("A diagram is not available. Repair the draft before exporting.");
        state.textContent=`${ids.length} questions · ready to download`;fallback.hidden=false;preview.hidden=true;
      }catch(error){
        if(current()){state.textContent=error.message||"Preview unavailable.";preview.disabled=false;const detail=document.createElement("p");detail.textContent="Preview could not be prepared. Retry Preview to load the saved questions.";if(!content.querySelector(".preview-question"))content.replaceChildren(heading,detail);}
      }finally{if(current()){print.disabled=false;preview.textContent=previousLabel;}}
    };
    preview.disabled=false;
    state.textContent="Ready";print.disabled=false;
    let downloading=false;
    print.onclick=async()=>{
      if(!current()||downloading)return;
      if(pdfUrl){const link=document.createElement("a");link.href=pdfUrl;link.download=(draft.title||"Quiz").replace(/[\\/:*?"<>|]/g,"_").slice(0,120)+".pdf";document.body.append(link);link.click();link.remove();return;}
      downloading=true;print.disabled=true;preview.disabled=true;print.textContent="Generating PDF…";print.setAttribute("aria-busy","true");
      try{
        state.textContent="Generating PDF with Mimo…";
        const url=await compiledPdfUrl({quizId,draftVersion:draft.version},current);
        if(!url)return;
        const link=document.createElement("a");link.href=url;link.download=(draft.title||"Quiz").replace(/[\\/:*?"<>|]/g,"_").slice(0,120)+".pdf";
        pdfUrl=url;
        document.body.append(link);link.click();link.remove();
        const frame=document.createElement("iframe");frame.src=url;frame.title="Compiled quiz PDF";frame.style.cssText="display:block;width:100%;height:75vh;border:1px solid #ddd;background:#fff";
        clearMath(content);content.replaceChildren(frame);fallback.hidden=true;preview.hidden=false;
        state.textContent=`PDF downloaded · ${ids.length} saved questions.`;
      }catch(error){
        if(current()){
          const alternative=preview.hidden?"Use Print / Save as PDF.":"Select Preview to use Print / Save as PDF.";
          state.textContent="PDF download failed: "+(error?.message||"Compiler unavailable")+" "+alternative;
        }
      }finally{downloading=false;if(current()){print.disabled=false;preview.disabled=false;print.textContent="Download PDF";print.removeAttribute("aria-busy");}}
    };
    await preview.onclick();
  }catch(error){if(current())state.textContent=error.message||"Could not prepare the PDF.";}
}

async function compiledPdfUrl(payload,current){
  const services=await getFirebaseServices();
  if(!current())return;
  const call=services.functionsSDK.httpsCallable(services.functions,"mimoQuizPdf",{timeout:115000});
  const {data}=await call(payload);
  if(!current())return;
  if(data?.contentType!=="application/pdf"||typeof data.base64!=="string"||data.base64.length>22000000)
    throw Error("Invalid PDF response.");
  const decoded=atob(data.base64);
  if(!decoded.startsWith("%PDF-"))throw Error("Invalid PDF response.");
  const raw=Uint8Array.from(decoded,c=>c.charCodeAt(0));
  return URL.createObjectURL(new Blob([raw],{type:"application/pdf"}));
}

export async function downloadAttemptPdf(attemptId,title,current){
  const url=await compiledPdfUrl({attemptId},current);
  if(!url)return;
  const link=document.createElement("a");
  link.href=url;
  link.download=(title||"Quiz").replace(/[\\/:*?"<>|]/g,"_").slice(0,120)+".pdf";
  document.body.append(link);
  try{link.click();}
  finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
}
