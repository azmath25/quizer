import {questionEntry} from "./quiz-question-entry.js";
import {api} from "../services/api.js";
import {getSession} from "../firebase-client.js";
import {readMimoBatchPage} from "../services/mimo-extraction.js";
import {uploadAsset,resolveImages} from "../services/assets.js";
import {problemPreview,typeset,clearMath} from "./math-content.js";
import {attachDiagramPicker,diagramSlots,privateDiagramCopy} from "./preview-images.js";

const el=(tag,text,cls)=>{
  const element=document.createElement(tag);
  if(text)element.textContent=text;
  if(cls)element.className=cls;
  return element;
};
function button(text,action){
  const b=el("button",text,"mini-btn");b.type="button";b.onclick=action;return b;
}

// The source and the quiz load independently. Only render the selected question.
export async function showDocumentQuiz(container,job){
  const epoch=getSession().epoch,quizId=job.quizId;
  const live=()=>container.isConnected&&getSession().epoch===epoch;
  const toolbar=el("div",null,"document-toolbar"),body=el("div",null,"document-sheet");
  const message=el("p","Loading questions…","ai-muted");
  message.setAttribute("role","status");
  container.replaceChildren(toolbar,message,body);
  const select=el("select");
  select.setAttribute("aria-label",quizId?"Quiz question":"Extracted page");
  const prev=button("Previous",()=>move(select.selectedIndex-1));
  const next=button("Next",()=>move(select.selectedIndex+1));
  const pages=(job.pages||[]).filter(p=>p.state==="completed");
  let draft,order,version=0,saving=false;
  const rows=new Map(),pins=new Map();
  const error=()=>{message.textContent="Could not load this question. Reopen the comparison to refresh the draft.";};
  try{
    if(quizId){
      const data=await api("getQuizDraft",{quizId,includeContent:true}).catch(error=>{
        if(error.details?.reason!=="INVALID_FIELDS")throw error;
        return api("getQuizDraft",{quizId});
      });
      if(!live())return;
      draft=data.draft;order=draft.itemOrder;
      for(const item of data.items)pins.set(item.itemId,item.problemRevisionId);
      for(const row of data.questions||[])if(pins.has(row.itemId)&&pins.get(row.itemId)===row.problemRevisionId)rows.set(row.itemId,row);
    }else order=pages.map(p=>p.number);
    if(!order.length){message.textContent="No questions available yet.";return;}
    order.forEach((id,i)=>select.add(new Option(quizId?"Q"+(i+1)+" of "+order.length:"Page "+id,String(i))));
    select.onchange=()=>move(select.selectedIndex);
    toolbar.append(prev,select,next);
    move(0);
  }catch{if(live())error();}

  function controls(i){
    prev.disabled=saving||i===0;next.disabled=saving||i===order.length-1;select.disabled=saving;
  }
  function move(i){
    if(saving||i<0||i>=order.length)return;
    select.selectedIndex=i;controls(i);
    clearMath(body);body.replaceChildren();body.scrollTop=0;message.textContent="Loading…";
    const token=++version;
    const current=()=>live()&&token===version;
    void draw(i,current).catch(()=>{if(current())error();});
  }
  async function draw(i,current){
    const id=order[i];
    if(!quizId){
      const {page}=await readMimoBatchPage(job.jobId,id);
      if(!current())return;
      message.textContent="Extracted text · the saved draft may differ.";
      for(const q of page.questions){
        const item=el("article",null,"preview-question");
        item.append(el("strong","Q"+q.printed_number),el("p",q.statement_latex));
        for(const option of q.options||[])item.append(el("p",option.label+". "+option.latex));
        if(q.has_figure)item.append(el("small","Check the diagram in the original."));
        body.append(item);
      }
      if(!page.questions.length)body.append(el("p","No questions on this page."));
      await typeset(body);return;
    }
    if(!rows.has(id)){
      const itemIds=order.slice(i,i+10);
      const result=await api("getQuizDraftItems",{quizId,itemIds});
      if(!current())return;
      for(const row of result.items){
        if(!itemIds.includes(row.itemId)||pins.get(row.itemId)!==row.problemRevisionId)throw Error("Draft changed");
        rows.set(row.itemId,row);
      }
    }
    const row=rows.get(id),slots=diagramSlots(row);
    const bindings={...row.content.questionAssetBindings,...row.grading?.solutionAssetBindings};
    const view=el("div"),edit=el("div");
    const improve=button("Edit text · AI review",()=>{
      if(!current()||saving)return;
      questionEntry({row,quizId,number:i+1,points:row.points,commit:async candidate=>{
        if(!current()||saving)throw Error("Reopen the draft.");
        saving=true;controls(i);
        try{
          await saveCopy({...candidate,metadata:{title:("Problem "+(i+1)+" · "+draft.title).slice(0,200),bankVisibility:"private",tags:[]}});
        }finally{saving=false;if(current())controls(i);}
      }});
    });
    body.replaceChildren(improve,view,edit);
    async function saveCopy(copy){
      const problem=await api("createProblem",copy,crypto.randomUUID());
      if(!current())throw Error("Reopen the draft.");
      const slot={itemId:id,problemId:problem.problemId,problemRevisionId:problem.revisionId,points:copy.content.defaultPoints};
      const saved=await api("saveQuizDraft",{quizId,expectedDraftVersion:draft.version,upsertItems:[slot]},crypto.randomUUID());
      if(!current())return;
      draft.version=saved.draftVersion;
      pins.set(id,slot.problemRevisionId);
      rows.set(id,{...row,...slot,content:copy.content,grading:copy.grading});
      saving=false;move(i);
    }
    message.textContent=slots.aliases.size?"Select a missing diagram to add an image.":"";
    view.innerHTML=problemPreview(slots.content,row.grading,{},i,row.points);
    const found=await resolveImages(bindings,{kind:"quiz_draft",id:quizId}).catch(()=>null);
    if(!current())return;
    if(found&&Object.keys(bindings).length)view.innerHTML=problemPreview(slots.content,row.grading,found,i,row.points);
    if(!found)message.textContent="Some saved diagrams could not load. Reopen to retry.";
    attachDiagramPicker(view,(alias,file)=>{
      if(!current()||saving)return;
      const image=el("img");
      const url=URL.createObjectURL(file);
      image.onload=image.onerror=()=>URL.revokeObjectURL(url);
      image.src=url;image.alt="Proposed diagram for question "+(i+1);
      const cancel=button("Cancel",()=>edit.replaceChildren());
      const save=button("Save diagram",async()=>{
        if(!current()||saving)return;
        saving=true;controls(i);save.disabled=cancel.disabled=true;
        message.textContent="Saving diagram…";
        try{
          const asset=await uploadAsset(file);
          if(!current())return;
          const copy=privateDiagramCopy(row,new Map([[alias,asset]]),"Problem "+(i+1)+" · "+draft.title);
          copy.content.defaultPoints=row.points;
          await saveCopy(copy);
          message.textContent="Diagram saved to this private draft.";
        }catch{
          if(current()){
            edit.replaceChildren();
            message.textContent="Save could not be confirmed. Reopen the draft before retrying.";
          }
        }finally{saving=false;if(current())controls(i);}
      });
      edit.replaceChildren(image,save,cancel);
      edit.scrollIntoView({block:"nearest"});
    },text=>{if(current())message.textContent=text;});
    await typeset(view);
  }
}
