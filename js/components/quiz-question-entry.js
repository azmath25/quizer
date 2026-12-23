import {mountQuestionReview} from "./question-review.js";
import {sheet,e} from "./ui.js";
import {problemPreview,typeset,clearMath} from "./math-content.js";
import {mountHandwriting} from "./handwriting.js";
import {privateDiagramCopy} from "./preview-images.js";
import {validateProblem} from "../../shared/schema.js";
import {splitLabeledChoices} from "../../shared/labeled-choices.js";
import {uploadAsset,resolveImages} from "../services/assets.js";
import {getSession} from "../firebase-client.js";

const label=i=>String.fromCharCode(65+i);
const references=(text,bindings)=>Object.fromEntries(
  [...text.matchAll(/\\includegraphics(?:\[[^\]]*\])?\s*\{([^}]+)\}/g)]
    .map(m=>m[1].trim()).filter(name=>Object.hasOwn(bindings,name)).map(name=>[name,bindings[name]]),
);

export function questionEntry({number,points=1,row,quizId,replace=false,commit,onNext}){
  const epoch=getSession().epoch;
  const base=row?privateDiagramCopy(row,new Map(),"Question "+number):null;
  const content=base?.content,grading=base?.grading;
  const heading=(row?"Edit":replace?"Replace":"Add")+" question "+number;
  const {node,close}=sheet({
    title:heading,wide:true,
    body:`<form id="question-entry" class="quick-edit">
      <div class="stack">
        <div data-review></div>
        <div class="answer-area stack">
          <label class="field">Question · text or LaTeX
            <textarea name="prompt" rows="5" maxlength="30000" placeholder="Type or paste a question, including any A–E choices.">${e(content?.statementLatex||"")}</textarea>
          </label>
          <button type="button" class="button secondary small" data-split hidden>Split labeled choices</button>
        </div>
        <div class="form-grid">
          <label class="field">Response
            <select name="mode"><option value="manual">Written response</option><option value="auto">Short answer</option><option value="choice">Multiple choice</option></select>
          </label>
          <label class="field">Points<input name="points" required type="number" min="0.00000001" max="1000" step="any" value="${points}"></label>
        </div>
        <div data-options hidden>
          <div data-list class="stack"></div>
          <div class="actions"><button type="button" class="button secondary small" data-add>Add choice</button>
          <button type="button" class="button ghost small" data-less>Remove last</button></div>
          <label class="field">Correct answer<select name="key"></select></label>
        </div>
        <label class="field" data-short hidden>Accepted answers · one per line<textarea name="accepted" rows="2">${e(grading?.acceptedAnswers.join("\n")||"")}</textarea></label>
        <label class="field">Solution · optional<textarea name="solution" rows="2" maxlength="30000">${e(grading?.explanationLatex||"")}</textarea></label>
      </div>
      <section class="quick-edit__preview"><h3>Preview</h3><div data-output></div></section>
    </form>`,
    footer:`<span class="small" role="status"></span>
      <button type="button" class="button ghost" data-cancel>Cancel</button>
      ${onNext?'<button type="submit" form="question-entry" class="button secondary" value="next">Save &amp; next</button>':""}
      <button type="submit" form="question-entry" class="button primary">Save draft</button>`,
  });
  const $=selector=>node.querySelector(selector);
  const form=$("form"),f=form.elements,prompt=f.prompt,output=$("[data-output]"),status=$("[role=status]");
  const live=()=>node.open&&epoch===getSession().epoch;
  let saving=false,dirty=false,timer,images={};
  const ink=mountHandwriting(prompt,{author:true,manual:false,onChange:()=>{dirty=true;}});
  const name="question-"+crypto.randomUUID()+".png";
  f.mode.value=content?.type==="choice"?"choice":content?.answerMode||"manual";
  let choiceIds=content?.options.map(o=>o.id)||[];
  const choices=()=>[...form.querySelectorAll("[data-choice]")].map(n=>n.value.trim());
  function setChoices(values,key=""){
    const list=$("[data-list]");
    list.replaceChildren();
    f.key.replaceChildren(new Option("Teacher marked · no key",""));
    values.forEach((value,i)=>{
      const wrap=document.createElement("label"),input=document.createElement("textarea");
      wrap.className="question-entry-choice";
      wrap.textContent=label(i);
      input.rows=2;input.maxLength=10000;input.dataset.choice=label(i);input.value=value;
      input.setAttribute("aria-label","Choice "+label(i));
      wrap.append(input);list.append(wrap);
      if(!choiceIds[i])choiceIds[i]=crypto.randomUUID();
      f.key.add(new Option(label(i),choiceIds[i]));
    });
    f.key.value=choiceIds.slice(0,values.length).includes(key)?key:"";
    $("[data-add]").disabled=values.length>=12;
    $("[data-less]").disabled=values.length<=2;
  }
  function collect(){
    const multiple=f.mode.value==="choice";
    const options=multiple?choices().map((textLatex,i)=>({id:choiceIds[i],textLatex})):[];
    const statementLatex=prompt.value.trim();
    const explanationLatex=f.solution.value.trim();
    const rubricLatex=grading?.rubricLatex||"";
    return {
      content:{type:multiple?"choice":"open",answerMode:multiple?(f.key.value?"auto":"manual"):f.mode.value,
        statementLatex,options,defaultPoints:Number(f.points.value),
        questionAssetBindings:references([statementLatex,...options.map(o=>o.textLatex)].join("\n"),content?.questionAssetBindings||{})},
      grading:{correctOptionId:multiple?f.key.value||null:null,
        acceptedAnswers:f.mode.value==="auto"?f.accepted.value.split("\n").map(x=>x.trim()).filter(Boolean):[],
        tolerance:grading?.tolerance??.000001,explanationLatex,rubricLatex,
        solutionAssetBindings:references(explanationLatex+"\n"+rubricLatex,grading?.solutionAssetBindings||{})}
    };
  }
  function render(){
    if(!live())return;
    const candidate=collect();
    clearMath(output);
    try{
      output.innerHTML=problemPreview(candidate.content,candidate.grading,images,number-1);
      void typeset(output);
    }catch{output.textContent="Check the LaTeX in your question.";}
  }
  function update(){
    const multiple=f.mode.value==="choice";
    $("[data-options]").hidden=!multiple;
    $("[data-short]").hidden=f.mode.value!=="auto";
    $("[data-split]").hidden=!splitLabeledChoices(prompt.value,{minimum:2})||choices().some(Boolean);
    clearTimeout(timer);timer=setTimeout(render,160);
  }
  setChoices(content?.options.length?content.options.map(o=>o.textLatex):["","","",""],grading?.correctOptionId);
  let drawing;
  if(row)mountQuestionReview({node,host:$("[data-review]"),row,quizId,live:()=>live()&&!saving,
    images:()=>images,stage:p=>{
      if(saving||!live())return;
      if((p.options||p.key&&content.type==="choice")&&(f.mode.value!=="choice"||choices().length!==content.options.length))
        throw Error("Restore the original choice count before applying.");
      if(drawing&&(p.file||p.statement||p.options))
        throw Error("A diagram is staged. Save it or reopen before changing its references.");
      if(p.file){
        const targets=[prompt,...form.querySelectorAll("[data-choice]")];
        const old=p.diagram;
        const alias=old||p.file.name;
        const marker="[Diagram required]";
        if(!old){
          const fields=targets.filter(t=>t.value.includes(marker));
          if(fields.length>1||fields[0]?.value.split(marker).length>2)throw Error("Keep only the placeholder you want to replace.");
          const ref="\\includegraphics{"+alias+"}";
          if(fields.length)fields[0].value=fields[0].value.replace(marker,ref);
          else prompt.value+="\n"+ref;
        }
        content.questionAssetBindings[alias]="pending";
        drawing={file:p.file,alias};
        images[alias]=p.url;
      }
      if(p.statement)prompt.value=p.statement;
      if(p.options)setChoices(p.options,f.key.value);
      if(p.solution)f.solution.value=p.solution;
      if(p.key){
        if(content.type==="choice")f.key.value=choiceIds[p.key.charCodeAt(0)-65];
        else{f.mode.value="auto";f.accepted.value=p.key;}
      }
      dirty=true;update();
    }});
  function split(){
    const match=splitLabeledChoices(prompt.value,{minimum:2});
    if(!match||choices().some(Boolean))return;
    const key=f.mode.value==="auto"?f.accepted.value.trim():"";
    prompt.value=match.statement;f.mode.value="choice";
    setChoices(match.choices);
    if(/^[A-L]$/.test(key)&&key.charCodeAt(0)-65<match.choices.length)f.key.selectedIndex=key.charCodeAt(0)-64;
    dirty=true;update();
  }
  $("[data-split]").onclick=split;
  prompt.addEventListener("paste",()=>setTimeout(()=>{
    if(live()&&f.mode.value==="manual"&&splitLabeledChoices(prompt.value))split();
  },0));
  $("[data-add]").onclick=()=>{setChoices([...choices(),""],f.key.value);dirty=true;update();$("[data-list] label:last-child textarea").focus();};
  $("[data-less]").onclick=()=>{setChoices(choices().slice(0,-1),f.key.value);dirty=true;update();};
  form.oninput=()=>{dirty=true;update();};
  form.onchange=update;
  function cancel(){
    if(!saving&&(!dirty||confirm("Discard changes to this question?")))close();
  }
  $("[data-cancel]").onclick=$("[data-close]").onclick=cancel;
  node.oncancel=event=>{event.preventDefault();cancel();};
  const logout=()=>close();
  document.addEventListener("session-cleared",logout);
  node.addEventListener("close",()=>{
    clearTimeout(timer);clearMath(output);
    document.removeEventListener("session-cleared",logout);
  });
  form.onsubmit=async event=>{
    event.preventDefault();
    if(saving||!live())return;
    const next=event.submitter?.value==="next";
    saving=true;node.inert=true;
    try{
      const candidate=collect();
      const c=candidate.content;
      if(ink?.hasInk){
        c.statementLatex=(c.statementLatex+"\n\\includegraphics{"+name+"}").trim();
        c.questionAssetBindings[name]="pending";
      }
      if(drawing&&!Object.hasOwn(c.questionAssetBindings,drawing.alias))throw Error("The staged diagram is missing from the question.");
      validateProblem(c,candidate.grading);
      if(drawing){
        status.textContent="Uploading diagram…";
        c.questionAssetBindings[drawing.alias]=await uploadAsset(drawing.file);
        if(!live())return;
      }
      if(ink?.hasInk){
        status.textContent="Uploading handwriting…";
        const file=await ink.file(name);
        if(!live())return;
        c.questionAssetBindings[name]=await uploadAsset(file);
      }
      if(!live())return;
      status.textContent="Saving draft…";
      await commit(candidate);
      close();
      if(next&&epoch===getSession().epoch)onNext();
    }catch(error){
      status.textContent=error.message||"Save failed. Try again.";
      if(error.staged)close();
    }finally{node.inert=false;saving=false;}
  };
  if(row)void resolveImages({...content.questionAssetBindings,...grading.solutionAssetBindings},{kind:"quiz_draft",id:quizId})
    .then(urls=>{images={...urls,...images};render();}).catch(()=>{});
  update();prompt.focus();
}
