import {getFirebaseServices,getSession} from "../firebase-client.js";
import {teacherChatHistory,canUseMimoTeacherChat} from "../services/mimo-chat.js";
import {tikzSource} from "../services/tikz-source.js";
import {latexHTML,typeset,clearMath} from "./math-content.js";

const element=(tag,text,cls)=>{
  const el=document.createElement(tag);
  el.textContent=text;
  if(cls)el.className=cls;
  return el;
};
const button=(title,run)=>{
  const b=element("button",title,"button secondary small");
  b.type="button";b.onclick=run;return b;
};
async function compilePicture(source){
  const s=await getFirebaseServices();
  const compile=s.functionsSDK.httpsCallable(s.functions,"mimoCompileDocument",{timeout:115000});
  const {data}=await compile({kind:"tikz",source,engine:"pdflatex",dpi:200});
  if(data?.contentType!=="image/png"||!data.base64?.startsWith("iVBORw0KGgo"))throw Error();
  const bytes=Uint8Array.from(atob(data.base64),c=>c.charCodeAt(0));
  return new File([bytes],"tikz-"+crypto.randomUUID()+".png",{type:"image/png"});
}

export function mountQuestionReview({node,host,row,quizId,live,stage,images}){
  if(!canUseMimoTeacherChat())return;
  const box=element("section","","question-review stack");
  const note=element("span","Review the saved question with Gemini 3.8 Flash. Up to $0.10 per request, separate from extraction.","small");
  note.setAttribute("aria-live","polite");
  const picker=document.createElement("select");
  picker.setAttribute("aria-label","Diagram to include with the saved question");
  picker.add(new Option("Text only",""));
  for(const alias of Object.keys(row.content.questionAssetBindings||{}))picker.add(new Option("Send diagram · "+alias,alias));
  const report=element("div","","stack");
  const urls=[];
  node.addEventListener("close",()=>{clearMath(report);for(const url of urls)URL.revokeObjectURL(url);});
  const run=button("Suggest improvements",async()=>{
    if(!live()||run.disabled)return;
    run.disabled=picker.disabled=true;
    note.textContent="Checking the saved question, choices and solution…";
    const diagram=picker.value;
    try{
      const p=await teacherChatHistory("question.suggest",{quizId,itemId:row.itemId,
        revision:row.problemRevisionId,requestId:crypto.randomUUID(),...(diagram?{diagram}:{})});
      if(!live())return;
      run.remove();picker.remove();
      note.textContent="Suggestion for the saved version · review before saving";
      const fields=[];
      const suggest=(key,title,values)=>{
        const group=element("div");
        const label=element("label"," "+title);
        const use=document.createElement("input");use.type="checkbox";label.prepend(use);
        fields.push([key,use]);group.append(label);
        for(const value of values){
          const view=element("div","","math-content");
          view.innerHTML=latexHTML(value,images());group.append(view);
        }
        report.append(group);
      };
      const reason=element("div","","math-content");
      reason.innerHTML=latexHTML(p.reason,images());report.append(reason);
      if(p.statement)suggest("statement","Question",[p.statement]);
      if(p.options)suggest("options","Choices",p.options.map((v,i)=>String.fromCharCode(65+i)+". "+v));
      if(p.solution)suggest("solution","Solution",[p.solution]);
      if(p.key)suggest("key","Correct answer",[p.key]);
      if(fields.length){
        const apply=button("Use selected changes",()=>{
          const selection=fields.filter(([,el])=>el.checked).map(([key])=>key);
          if(!selection.length){note.textContent="Select the changes you want to try.";return;}
          try{
            stage(Object.fromEntries(selection.map(key=>[key,p[key]])));
            note.textContent="Changes staged. Review the preview, then Save draft to keep them.";
          }catch(error){note.textContent=error.message;}
        });
        report.append(apply);
      }
      if(p.tikz){
        const source=element("textarea",p.tikz);source.rows=6;source.setAttribute("aria-label","Suggested TikZ");
        report.append(element("strong","Suggested TikZ"),source);
        if(getSession().role==="admin"){
          const preview=element("div");
          source.oninput=()=>preview.replaceChildren();
          const render=button("Preview TikZ",async()=>{
            const tex=tikzSource(source.value);
            if(!tex){note.textContent="Check the TikZ environment.";return;}
            render.disabled=source.disabled=true;
            note.textContent="Rendering diagram…";
            try{
              const file=await compilePicture(tex);
              if(!live())return;
              const url=URL.createObjectURL(file);
              urls.push(url);
              const image=element("img");image.src=url;image.alt="Proposed diagram";
              const use=button(diagram?"Replace "+diagram:"Use diagram",()=>{
                try{stage({file,diagram,url});use.disabled=true;note.textContent="Diagram staged. Save draft to keep it.";}
                catch(error){note.textContent=error.message;}
              });
              preview.replaceChildren(image,use);
              note.textContent="Compare the geometry and labels before applying.";
            }catch{note.textContent="Rendering failed. Check the TikZ and try again.";}
            finally{render.disabled=source.disabled=false;}
          });
          report.append(render,preview);
        }
      }
      void typeset(report);
    }catch(error){
      note.textContent=error.details?.reason==="DRAFT_CHANGED"?"The draft changed. Reopen this question.":
        "Review unavailable. Your draft is unchanged. No automatic retry.";
      run.disabled=picker.disabled=false;
    }
  });
  box.append(note);
  if(picker.options.length>1)box.append(picker);
  box.append(run,report);host.append(box);
}
