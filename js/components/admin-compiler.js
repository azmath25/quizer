import {tikzSource} from "../services/tikz-source.js";
import {getFirebaseServices,getSession} from "../firebase-client.js";
let dialog=null;
const make=(tag,text="")=>{const el=document.createElement(tag);el.textContent=text;return el;};
export function openAdminCompiler(){
  const session=getSession();
  if(session.role!=="admin")throw Error("The private raw-LaTeX compiler is administrator-only.");
  if(dialog?.isConnected){dialog.showModal();return;}
  const epoch=session.epoch;
  dialog=make("dialog");dialog.className="quizer-compiler-dialog";
  const head=make("div");head.className="compiler-head";head.append(make("h2","Compiler"));
  const close=make("button","Close");close.className="button secondary";close.onclick=()=>dialog.close();head.append(close);
  const info=make("p","Compile each figure independently. A failed figure never discards other outputs. PDF supports pdfLaTeX and XeLaTeX.");
  const list=make("div");list.className="compiler-list";
  const add=make("button","+ Add figure or PDF");add.className="button secondary";
  const disposers=[];let count=0;
  function addCard(defaultKind="tikz"){
    const card=make("section");card.className="compiler-card";const number=++count;
    const title=make("h3","Source "+number),kind=make("select");
    for(const [value,label] of [["tikz","TikZ → PNG"],["pdf","LaTeX → PDF"]]){const option=make("option",label);option.value=value;kind.append(option);}
    kind.value=defaultKind;
    const engine=make("select");for(const value of ["xelatex","pdflatex"]){const option=make("option",value);option.value=value;engine.append(option);}
    engine.hidden=kind.value!=="pdf";engine.setAttribute("aria-label","PDF engine");kind.setAttribute("aria-label","Output type");
    const source=make("textarea");source.rows=7;source.setAttribute("aria-label","LaTeX source");
    source.placeholder=kind.value==="pdf"?"Paste a complete LaTeX document":"Paste a TikZ picture or standalone LaTeX document";
    kind.onchange=()=>{engine.hidden=kind.value!=="pdf";source.placeholder=kind.value==="pdf"?"Paste a complete LaTeX document":"Paste a TikZ picture or standalone LaTeX document";};
    const run=make("button","Compile");run.className="button primary";
    const remove=make("button","Remove");remove.className="button secondary";
    const actions=make("div");actions.className="actions";actions.append(kind,engine,run,remove);
    const state=make("p");state.setAttribute("role","status");const output=make("div");output.className="compiler-output";
    let url=null;const release=()=>{if(url)URL.revokeObjectURL(url);url=null;};disposers.push(release);
    remove.onclick=()=>{release();card.remove();};
    run.onclick=async()=>{
      if(!source.value.trim())return state.textContent="Enter LaTeX source.";
      const requestedKind=kind.value;
      run.disabled=kind.disabled=engine.disabled=true;state.textContent="Compiling this source…";
      try{
        const services=await getFirebaseServices();
        if(getSession().epoch!==epoch)throw Error("Session changed.");
        const fn=services.functionsSDK.httpsCallable(services.functions,"mimoCompileDocument",{timeout:115000});
        const {data}=await fn({kind:requestedKind,source:requestedKind==="tikz"?(tikzSource(source.value)??source.value):source.value,engine:engine.value,dpi:160});
        if(getSession().epoch!==epoch||!card.isConnected)return;
        const bytes=Uint8Array.from(atob(data.base64),c=>c.charCodeAt(0));
        release();url=URL.createObjectURL(new Blob([bytes],{type:data.contentType}));output.replaceChildren();
        if(requestedKind==="tikz"){const img=make("img");img.src=url;img.alt="Compiled TikZ figure";output.append(img);}
        const link=make("a","Download "+(requestedKind==="tikz"?"PNG":"PDF"));link.href=url;link.download="mimo-source-"+number+(requestedKind==="tikz"?".png":".pdf");link.className="button secondary";output.append(link);
        state.textContent="Compiled successfully.";
      }catch(e){state.textContent=(e.message||"Compilation failed.")+" Source retained; edit and retry.";}
      finally{run.disabled=kind.disabled=engine.disabled=false;}
    };
    card.append(title,source,actions,state,output);list.append(card);
  }
  add.onclick=()=>addCard();dialog.append(head,info,list,add);document.body.append(dialog);addCard();
  document.addEventListener("session-cleared",()=>{for(const fn of disposers)fn();dialog?.remove();dialog=null;},{once:true});
  dialog.showModal();
}
