import {localEdit} from "../../shared/quiz-intent.js";
import {applyPlan,checkDiagramReferences} from "./draft-plan.js";
import {privateDiagramCopy} from "../components/preview-images.js";

const normalize=s=>s.trim().toLowerCase().normalize("NFC");
const words=s=>normalize(s).normalize("NFKD").replace(/\p{M}/gu,"").replace(/ı/g,"i").match(/[\p{L}\p{N}]+/gu)||[];
export async function findDraft(api,title,linked,choose,{readOnly=false}={}){
  if(!title.trim()){
    if(!linked)throw Error("Name the quiz you want to edit first.");
    return linked;
  }
  let cursor;
  const matches=[],unordered=[];
  const terms=readOnly?words(title):[];
  do{
    const page=await api("listMyQuizzes",{limit:20,lifecycle:"active",...(cursor?{cursor}:{})});
    for(const q of page.items){
      const candidate={id:q.quizId??q.id,title:q.title};
      if(normalize(q.title||"").includes(normalize(title)))matches.push(candidate);
      else if(terms.length){
        const tokens=words(q.title||"");
        if(terms.every(term=>tokens.includes(term)))unordered.push(candidate);
      }
    }
    cursor=page.nextCursor;
  }while(cursor);
  if(!matches.length)matches.push(...unordered);
  if(!matches.length)throw Error("No matching quiz in My quizzes.");
  const exact=matches.filter(q=>normalize(q.title)===normalize(title));
  const choices=exact.length?exact:matches;
  return choices.length===1?choices[0]:choose(choices);
}

export async function editFromChat(plan,linked,file,{api,upload,choose,approve,current,propose,message=""}){
  const target=await findDraft(api,plan.title,linked,choose);
  if(!target||!current())return;
  const quizId=target.id;
  if(plan.action==="plan"){
    const local=localEdit(message);
    if(local?.points&&plan.numbers.length===1&&plan.numbers[0]===local.number&&target.version!=null)
      return applyPlan(target,{version:target.version,ops:[{op:"edit",...local}]},{api,current,approve});
    const selection=plan.numbers.length?"questions "+plan.numbers.join(", "):"all questions";
    if(!approve("Send "+selection+" and their answers from "+target.title+" to Mimo for an edit proposal?"))return;
    return applyPlan(target,await propose(quizId,plan.numbers,target.version),{api,current,approve});
  }
  const {draft,items}=await api("getQuizDraft",{quizId});
  if(target.version!=null&&target.version!==draft.version)
    throw Error("Draft changed. Reopen the conversation and select the target again.");
  const title=draft.title||target.title;
  const save={quizId,expectedDraftVersion:draft.version};
  if(!current())return;
  if(plan.action==="link")return {id:quizId,title,notice:"Linked draft"};
  if(plan.action==="rename"){
    if(title===plan.newTitle)return;
    if(!approve(title+" → "+plan.newTitle))return;
    const saved=await api("saveQuizDraft",{...save,patch:{title:plan.newTitle}});
    return {id:quizId,title:plan.newTitle,notice:"Draft renamed",undo:{quizId,expectedDraftVersion:saved?.draftVersion,patch:{title}}};
  }
  if(!["replace","image"].includes(plan.action))throw Error("Unsupported draft operation.");
  const itemId=draft.itemOrder[plan.number-1],slot=items.find(i=>i.itemId===itemId);
  if(!slot)throw Error("Question not found in this draft.");
  const {items:[row]}=await api("getQuizDraftItems",{quizId,itemIds:[itemId]});
  if(!row||row.itemId!==itemId||row.problemRevisionId!==slot.problemRevisionId)throw Error("Refresh this draft first.");
  const copy=privateDiagramCopy(row,new Map(),"Problem "+plan.number+" · "+title);
  const c=copy.content,old=c.statementLatex;
  const label=title+" · Question "+plan.number;
  if(!current())return;
  if(plan.action==="replace"){
    if(!plan.before||old.split(plan.before).length!==2)throw Error("Quote a unique part of the question exactly.");
    c.statementLatex=old.replace(plan.before,()=>plan.after);
    if(c.statementLatex===old)return;
    checkDiagramReferences(old,c.statementLatex);
    if(!approve(label+"\n\n"+old+"\n\n→ "+c.statementLatex+"\n\nAnswers and points stay unchanged."))return;
  }else{
    if(!file||!["image/png","image/jpeg"].includes(file.type)||file.size>4194304)throw Error("Attach a PNG or JPEG up to 4 MB.");
    const aliases=Object.keys(c.questionAssetBindings);
    const missing=old.includes("[Diagram required]");
    if(!missing&&aliases.length>1)throw Error("Choose the exact picture in the quiz preview.");
    if(!approve(label+"\n\n"+old+"\n\n"+(!missing&&aliases.length?"Replace image with ":"Add image ")+file.name+"?"))return;
    let alias=missing?"diagram.png":aliases[0]||"diagram.png";
    if(missing)for(let i=2;aliases.includes(alias);i++)alias="diagram"+i+".png";
    c.questionAssetBindings[alias]=await upload(file);
    if(missing)c.statementLatex=old.replace("[Diagram required]","\\includegraphics{"+alias+"}");
    else if(!aliases.length)c.statementLatex=old.trim()+"\n\\includegraphics{"+alias+"}";
  }
  if(!current())return;
  const created=await api("createProblem",copy,crypto.randomUUID());
  if(!current())return;
  const saved=await api("saveQuizDraft",{...save,upsertItems:[{itemId,problemId:created.problemId,
    problemRevisionId:created.revisionId,points:slot.points}]});
  return {id:quizId,title,notice:"Updated question "+plan.number+" in draft",undo:{quizId,expectedDraftVersion:saved?.draftVersion,upsertItems:[{itemId,problemId:slot.problemId,problemRevisionId:slot.problemRevisionId,points:slot.points}]}};
}
