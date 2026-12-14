import {validateProblem,validateSettings} from "../../shared/schema.js";
import {privateDiagramCopy} from "../components/preview-images.js";
import {latexDiagnostics} from "../../shared/latex-quality.js";
const check=ok=>{if(!ok)throw Error("The proposed edits are invalid. Try a more specific request.");};
const keys={edit:["number","statement","answer","solution","points"],add:["statement","answer","solution","points"],
  remove:["number"],move:["number","to"],settings:["title","durationSeconds","penalty","shuffleQuestions","shuffleOptions","allowBack"]};
const ref=slot=>({itemId:slot.itemId,problemId:slot.problemId,problemRevisionId:slot.problemRevisionId,points:slot.points});
const valid=v=>typeof v==="string"&&v.trim()&&!latexDiagnostics(v).length;

export async function applyPlan(target,plan,{api,current,approve}){
  const quizId=target.id,{draft,items}=await api("getQuizDraft",{quizId});
  if(draft.version!==plan.version)throw Error("Draft changed. Ask again using the latest version.");
  check(Array.isArray(plan.ops)&&plan.ops.length>0&&plan.ops.length<=20);
  const order=[...draft.itemOrder],remove=[],patch={},diff=[],writes=[],restore=[],newKeys=[];
  // A plan can touch up to 20 slots, the same bound as the draft reader.
  const needed=new Set();
  for(const op of plan.ops){
    if(op?.op!=="edit"||!["statement","answer","solution"].some(k=>Object.hasOwn(op,k)))continue;
    check(Number.isInteger(op.number)&&op.number>=1&&op.number<=order.length);
    needed.add(order[op.number-1]);
  }
  if(!current())return;
  const originals=new Map();
  if(needed.size){
    const rows=await api("getQuizDraftItems",{quizId,itemIds:[...needed]});
    for(const row of rows.items)originals.set(row.itemId,row);
  }
  const touched=new Set();
  for(const op of plan.ops){
    check(op&&Object.hasOwn(keys,op.op)&&Object.keys(op).every(k=>k==="op"||keys[op.op].includes(k)));
    if(op.op==="settings"){
      const {op:_,title,...settings}=op;
      if(title!==undefined){check(valid(title)&&title.length<=200);patch.title=title;diff.push(draft.title+" → "+title);}
      for(const [k,v] of Object.entries(settings))diff.push(k+": "+draft.settings[k]+" → "+v);
      validateSettings(settings,draft.settings);
      patch.settings={...patch.settings,...settings};continue;
    }
    const adding=op.op==="add",id=adding?"new_"+crypto.randomUUID():draft.itemOrder[op.number-1];
    if(!adding)check(Number.isInteger(op.number)&&id&&order.includes(id));
    const label=adding?"New question":"Q"+op.number;
    if(op.op==="move"){
      check(Number.isInteger(op.to)&&op.to>0&&op.to<=order.length);
      order.splice(order.indexOf(id),1);order.splice(op.to-1,0,id);diff.push(label+" → position "+op.to);continue;
    }
    check(!touched.has(id));touched.add(id);
    const slot=items.find(s=>s.itemId===id);
    if(!adding){check(slot);restore.push(ref(slot));}
    if(op.op==="remove"){
      order.splice(order.indexOf(id),1);remove.push(id);diff.push("Remove "+label);continue;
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
    if(op.points!==undefined)diff.push(label+" points: "+(slot?.points??"")+" → "+points);
    if(copy){
      const c=copy.content,g=copy.grading;
      for(const [key,obj,field] of [["statement",c,"statementLatex"],["solution",g,"explanationLatex"]]){
        if(!(key in op))continue;
        check(valid(op[key]));
        check((obj[field]||"").split("[Diagram required]").length===op[key].split("[Diagram required]").length);
        diff.push(label+" "+key+": "+obj[field]+" → "+op[key]);obj[field]=op[key];
      }
      if("answer" in op){
        check(valid(op.answer));diff.push(label+" answer: "+(g.correctOptionId||g.acceptedAnswers.join(", "))+" → "+op.answer);
        if(c.type==="choice")g.correctOptionId=op.answer;
        else{g.acceptedAnswers=[op.answer];c.answerMode="auto";}
      }
      validateProblem(c,g);
    }
    writes.push({id,adding,points,copy,slot});
  }
  check(order.length<=100&&diff.length);
  if(!current()||!approve(draft.title+" · version "+draft.version+"\n\n"+diff.join("\n\n")+"\n\nSave to private draft only?"))return;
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
