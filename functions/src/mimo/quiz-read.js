import {linkDoc} from "./draft-agent.js";

// Never send retrieved private content to a provider. Only the authenticated
// owner's existing draft is read through the normal server dispatch boundary.
export async function readQuizTurn({auth,uid,data,dispatch,store,db,fail}){
  const {quizId,threadId,number,message,requestId}=data;
  if(typeof quizId!=="string"||!/^[-\w]{1,128}$/.test(quizId)||
     !Number.isInteger(number)||number<1||number>100||
     typeof message!=="string"||!message.trim()||message.length>3000||
     typeof requestId!=="string"||!/^[-\w]{16,90}$/.test(requestId)||
     (threadId!=null&&(typeof threadId!=="string"||!/^[a-f0-9-]{36}$/i.test(threadId))))fail("INVALID_FIELDS");
  if(threadId)await store.getThread(uid,threadId);
  const read=async(action,args={})=>(await dispatch(auth,{apiVersion:2,action,quizId,...args})).data;
  const {quiz,draft,items}=await read("getQuizDraft");
  if(quiz?.ownerId!==uid||quiz.lifecycle!=="active")fail("ROLE_REQUIRED");
  const itemId=draft?.itemOrder?.[number-1],slot=items?.find(x=>x.itemId===itemId);
  if(!itemId||!slot)fail("INVALID_FIELDS");
  const loaded=await read("getQuizDraftItems",{itemIds:[itemId]});
  const row=loaded.items?.[0];
  if(!row||row.itemId!==itemId||row.problemRevisionId!==slot.problemRevisionId||
     (loaded.draftVersion!=null&&loaded.draftVersion!==draft.version))fail("DRAFT_CHANGED");
  const c=row.content;
  if(typeof c?.statementLatex!=="string"||!c.statementLatex.trim())fail("INVALID_FIELDS");
  const fresh=await read("getQuizDraft");
  if(fresh.quiz?.ownerId!==uid||fresh.draft?.version!==draft.version||
     fresh.draft.itemOrder[number-1]!==itemId)fail("DRAFT_CHANGED");
  const options=(c.options||[]).map((o,i)=>String.fromCharCode(65+i)+") "+o.textLatex);
  const reply=["**"+draft.title+" · Question "+number+" (draft)**",c.statementLatex,...options,
    ...(Object.keys(c.questionAssetBindings||{}).length?["Open the linked quiz to view its original diagrams."]:[])].join("\n\n");
  if(reply.length>14000)fail("DRAFT_TOO_LONG");
  const saved=await store.saveTurn({uid,threadId,requestId,message,reply,capability:"quiz.read"});
  const ref=linkDoc(db,uid,saved.threadId),old=(await ref.get()).data()||{};
  const relatedQuizzes=[...new Set([quizId,old.id,...(old.relatedQuizzes||[])].filter(Boolean))].slice(0,30);
  // Preserve active edit link; retrieval must not change the selected draft.
  await ref.set({...old,relatedQuizzes},{merge:true});
  return {...saved,reply,quiz:{id:quizId,title:draft.title},number};
}
