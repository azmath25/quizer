import {privateDiagramCopy} from "../components/preview-images.js";

const normalize=s=>s.trim().toLowerCase().normalize("NFC");
export async function findDraft(api,title,linked,choose){
  if(!title.trim()){
    if(!linked)throw Error("Name the quiz you want to edit first.");
    return linked;
  }
  let cursor;
  const matches=[];
  do{
    const page=await api("listMyQuizzes",{limit:20,lifecycle:"active",...(cursor?{cursor}:{})});
    for(const q of page.items)if(normalize(q.title||"").includes(normalize(title)))
      matches.push({id:q.quizId??q.id,title:q.title});
    cursor=page.nextCursor;
  }while(cursor);
  if(!matches.length)throw Error("No matching quiz in My quizzes.");
  const exact=matches.filter(q=>normalize(q.title)===normalize(title));
  const choices=exact.length?exact:matches;
  return choices.length===1?choices[0]:choose(choices);
}

export async function editFromChat(plan,linked,file,{api,upload,choose,approve,current}){
  const target=await findDraft(api,plan.title,linked,choose);
  if(!target||!current())return;
  const quizId=target.id;
  const {draft,items}=await api("getQuizDraft",{quizId});
  const title=draft.title||target.title;
  const save={quizId,expectedDraftVersion:draft.version};
  if(!current())return;
  if(plan.action==="link")return {id:quizId,title,notice:"Linked draft"};
  if(plan.action==="rename"){
    if(!approve(title+" → "+plan.newTitle))return;
    await api("saveQuizDraft",{...save,patch:{title:plan.newTitle}});
    return {id:quizId,title:plan.newTitle,notice:"Draft renamed"};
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
    if(!approve(label+"\n\n"+old+"\n\n→ "+c.statementLatex+"\n\nAnswers and points stay unchanged."))return;
  }else{
    if(!file||!["image/png","image/jpeg"].includes(file.type)||file.size>4194304)throw Error("Attach a PNG or JPEG up to 4 MB.");
    const aliases=Object.keys(c.questionAssetBindings);
    if(aliases.length>1)throw Error("Choose the exact picture in the quiz preview.");
    if(!approve(label+"\n\n"+old+"\n\n"+(aliases.length?"Replace image with ":"Add image ")+file.name+"?"))return;
    const alias=aliases[0]||"diagram.png";
    c.questionAssetBindings[alias]=await upload(file);
    if(!aliases.length)c.statementLatex=old.replace("[Diagram required]","").trim()+"\n\\includegraphics{"+alias+"}";
  }
  if(!current())return;
  const created=await api("createProblem",copy,crypto.randomUUID());
  if(!current())return;
  await api("saveQuizDraft",{...save,upsertItems:[{itemId,problemId:created.problemId,
    problemRevisionId:created.revisionId,points:slot.points}]});
  return {id:quizId,title,notice:"Updated question "+plan.number+" in draft"};
}
