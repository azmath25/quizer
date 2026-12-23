import {questionKey} from "../../shared/quiz-fulfillment.js";
import {validateProblem,validateSettings} from "../../shared/schema.js";
import {privateDiagramCopy} from "../components/preview-images.js";
import {latexDiagnostics} from "../../shared/latex-quality.js";
const check=ok=>{if(!ok)throw Error("The proposed edits are invalid. Try a more specific request.");};
const keys={edit:["number","statement","answer","solution","points"],add:["statement","answer","solution","points"],
  remove:["number"],move:["number","to"],settings:["title","durationSeconds","penalty","shuffleQuestions","shuffleOptions","allowBack"]};
const ref=slot=>({itemId:slot.itemId,problemId:slot.problemId,problemRevisionId:slot.problemRevisionId,points:slot.points});
const valid=v=>typeof v==="string"&&v.trim()&&!latexDiagnostics(v).length;

// Only the dedicated image operation can change a diagram or satisfy a missing slot.
export function checkDiagramReferences(before,after){
  const refs=text=>text.match(/\[Diagram required\]|\\includegraphics\s*(?:\[[^\]]*\]\s*)?\{[^}]*\}/g)||[];
  if(JSON.stringify(refs(before))!==JSON.stringify(refs(after)))
    throw Error("Keep all diagram references. Attach an image or replace it in preview.");
}

export async function applyPlan(target,plan,{api,current,approve}){
  const quizId=target.id,{draft,items}=await api("getQuizDraft",{quizId});
  if(draft.version!==plan.version)throw Error("Draft changed. Ask again using the latest version.");
  check(Array.isArray(plan.ops)&&plan.ops.length<=61);
  if(!plan.ops.length)return;
  const order=[...draft.itemOrder],remove=[],patch={},diff=[],writes=[],restore=[],newKeys=[];
  // Keep reads bounded. Save the combined diff with one expected version.
  const needed=new Set();
  for(const op of plan.ops){
    if(op?.op!=="edit"||!["statement","answer","solution"].some(k=>Object.hasOwn(op,k)))continue;
    check(Number.isInteger(op.number)&&op.number>=1&&op.number<=order.length);
    needed.add(order[op.number-1]);
  }
  if(!current())return;
  const originals=new Map();
  const requested=[...needed];
  for(let i=0;i<requested.length;i+=20){
    if(!current())return;
    const rows=await api("getQuizDraftItems",{quizId,itemIds:requested.slice(i,i+20)});
    for(const row of rows.items)originals.set(row.itemId,row);
  }
  const touched=new Set();
  for(const op of plan.ops){
    check(op&&Object.hasOwn(keys,op.op)&&Object.keys(op).every(k=>k==="op"||keys[op.op].includes(k)));
    if(op.op==="settings"){
      check(!Object.hasOwn(patch,"settings"));
      const {op:_,title,...settings}=op;
      if(title!==undefined&&title!==draft.title){check(valid(title)&&title.length<=200);patch.title=title;diff.push(draft.title+" → "+title);}
      for(const [k,v] of Object.entries(settings))if(draft.settings[k]!==v)diff.push(k+": "+draft.settings[k]+" → "+v);
      validateSettings(settings,draft.settings);
      patch.settings={...patch.settings,...settings};continue;
    }
    const adding=op.op==="add",id=adding?"new_"+crypto.randomUUID():draft.itemOrder[op.number-1];
    if(!adding)check(Number.isInteger(op.number)&&id&&order.includes(id));
    const label=adding?"New question":"Q"+op.number;
    if(op.op==="move"){
      check(Number.isInteger(op.to)&&op.to>0&&op.to<=order.length);
      if(order.indexOf(id)===op.to-1)continue;
      order.splice(order.indexOf(id),1);order.splice(op.to-1,0,id);diff.push(label+" → position "+op.to);continue;
    }
    check(!touched.has(id));touched.add(id);
    const slot=items.find(s=>s.itemId===id);
    if(!adding)check(slot);
    if(op.op==="remove"){
      restore.push(ref(slot));order.splice(order.indexOf(id),1);remove.push(id);diff.push("Remove "+label);continue;
    }
    const points=op.points??slot?.points??1;
    check(Number.isFinite(points)&&points>0&&points<=1000);
    let copy;
    if(adding){
      check(valid(op.statement)&&valid(op.answer));
      order.push(id);newKeys.push(id);
      copy={metadata:{title:op.statement.slice(0,140),bankVisibility:"private",tags:[]},
        content:{type:"open",answerMode:"auto",options:[],statementLatex:"",defaultPoints:points,questionAssetBindings:{}},
        grading:{correctOptionId:null,acceptedAnswers:[],solutionAssetBindings:{},explanationLatex:"",rubricLatex:"",tolerance:0.000001}};
    }else if(["statement","answer","solution"].some(k=>Object.hasOwn(op,k))){
      const row=originals.get(id);
      check(row?.itemId===id&&row.problemRevisionId===slot.problemRevisionId);
      copy=privateDiagramCopy(row,new Map(),label+" · "+draft.title);
    }
    if(op.points!==undefined&&op.points!==slot?.points)diff.push(label+" points: "+(slot?.points??"")+" → "+points);
    if(copy){
      const c=copy.content,g=copy.grading,prior=diff.length;
      for(const [key,obj,field] of [["statement",c,"statementLatex"],["solution",g,"explanationLatex"]]){
        if(!(key in op))continue;
        check(valid(op[key]));
        checkDiagramReferences(obj[field]||"",op[key]);
        if(!adding&&(obj[field]||"")===op[key])continue;
        diff.push(label+" "+key+": "+obj[field]+" → "+op[key]);obj[field]=op[key];
      }
      if("answer" in op&&(adding||(c.type==="choice"?g.correctOptionId!==op.answer:
        c.answerMode!=="auto"||g.acceptedAnswers.length!==1||g.acceptedAnswers[0]!==op.answer))){
        check(valid(op.answer));diff.push(label+" answer: "+(g.correctOptionId||g.acceptedAnswers.join(", "))+" → "+op.answer);
        if(c.type==="choice"){g.correctOptionId=op.answer;c.answerMode="auto";}
        else{g.acceptedAnswers=[op.answer];c.answerMode="auto";}
      }
      if(!adding&&prior===diff.length)copy=null;
      else validateProblem(c,g);
    }
    if(!copy&&points===slot?.points)continue;
    if(!adding)restore.push(ref(slot));
    writes.push({id,adding,points,copy,slot});
  }
  check(order.length<=100&&writes.length+remove.length<=60);
  if(!diff.length)return;
  // Compare the inspected scope without fetching other private questions.
  const prompts=new Map(),replacements=new Map(writes.filter(w=>w.copy).map(w=>[w.id,w.copy.content.statementLatex]));
  const warnings=[];
  for(const [i,id] of order.entries()){
    const prompt=replacements.get(id)??originals.get(id)?.content?.statementLatex;
    if(!prompt)continue;
    const key=questionKey(prompt);
    if(prompts.has(key))warnings.push("Q"+(i+1)+" repeats the prompt of Q"+prompts.get(key)+".");
    else prompts.set(key,i+1);
  }
  if(replacements.size)warnings.push("Check the changed mathematics and answer keys before saving.");
  if(!current()||!approve([draft.title+" · version "+draft.version,...warnings,...diff,"Save to private draft only?"].join("\n\n")))return;
  const upsertItems=[];
  for(const {id,adding,points,copy,slot} of writes){
    if(!current())return;
    const next=copy?await api("createProblem",copy,crypto.randomUUID()):null;
    upsertItems.push({...(adding?{clientKey:id}:{itemId:id}),points,problemId:next?.problemId??slot.problemId,
      problemRevisionId:next?.revisionId??slot.problemRevisionId});
  }
  if(!current())return;
  const saved=await api("saveQuizDraft",{quizId,expectedDraftVersion:draft.version,patch,upsertItems,removeItemIds:remove,itemOrder:order});
  // Removed slots must be recreated with client keys. Problem revisions stay immutable.
  const remap=new Map(remove.map(id=>[id,"new_"+crypto.randomUUID()]));
  const undo={quizId,expectedDraftVersion:saved.draftVersion,
    patch:{title:draft.title,settings:Object.fromEntries(Object.keys(patch.settings||{}).map(k=>[k,draft.settings[k]]))},
    removeItemIds:newKeys.map(k=>saved.itemIdMap[k]),
    upsertItems:restore.map(({itemId,...s})=>({...s,...(remap.has(itemId)?{clientKey:remap.get(itemId)}:{itemId})})),
    itemOrder:draft.itemOrder.map(id=>remap.get(id)||id)};
  return {id:quizId,title:patch.title||draft.title,notice:"Draft updated",undo};
}

// Keep the classifier plus up to three proposals inside the teacher minute quota.
// A rejected, abandoned or stale part never reaches the private-draft write step.
export async function collectProposal(input,{request,current,approve,progress,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}){
  const first=await request(input);
  if(first.ops)return first;
  const {version,parts}=first;
  check(Number.isInteger(version)&&Number.isInteger(parts)&&parts>1&&parts<=60);
  const ops=[];
  if(!current()||!approve("This edit needs "+parts+" AI requests (up to $"+(parts*.05).toFixed(2)+"). Review all changes together before saving?"))
    return {ops,version};
  let start=Date.now();
  for(let part=0;part<parts;part++){
    if(!current())return {ops:[],version};
    if(part>0&&part%3===0){
      progress("Waiting for the next AI quota window…");
      await sleep(Math.max(0,start+61000-Date.now()));
      start=Date.now();
      if(!current())return {ops:[],version};
    }
    progress("Preparing draft changes · "+(part+1)+" / "+parts);
    const result=await request({...input,version,part});
    check(result.version===version&&result.parts===parts&&Array.isArray(result.ops));
    ops.push(...result.ops);
  }
  return {version,ops};
}
