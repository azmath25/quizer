import {linkDoc} from "./draft-agent.js";
import {readPrivatePublishedBundle} from "../bundles/published-bundle.js";
import {createPrivateBundleStoragePort} from "../bundles/private-storage.js";

const key=x=>typeof x==="string"&&/^[-\w]{1,128}$/.test(x);
async function publishedQuestion(db,storage,quizId,uid,number,fail){
  const path="quizzes/"+quizId;
  const owner=async()=>{
    const quiz=(await db.doc(path).get()).data();
    if(quiz?.ownerId!==uid||quiz.lifecycle!=="active")fail("ROLE_REQUIRED");
    if(!key(quiz.publishedRevisionId))fail("PUBLISHED_UNAVAILABLE");
    return quiz.publishedRevisionId;
  };
  const revisionId=await owner(),root=path+"/revisions/"+revisionId;
  const rev=(await db.doc(root).get()).data();
  const id=rev?.itemOrder?.[number-1];
  if(rev?.state!=="ready"||!key(id))fail("PUBLISHED_UNAVAILABLE");
  let content;
  if(rev.bundle){
    const bundle=await readPrivatePublishedBundle({quizId,revisionId,manifest:rev.bundle,
      authorizePinnedRead:async()=>({authorized:true,pinnedRevisionId:await owner()}),
      readObject:createPrivateBundleStoragePort({enabled:true,bucket:storage()}).readExact});
    if(bundle.itemOrder[number-1]!==id)fail("DRAFT_CHANGED");
    content=bundle.items.find(item=>item.itemId===id)?.content;
  }else{
    const item=(await db.doc(root+"/items/"+id).get()).data();
    if(item?.itemId!==id)fail("PUBLISHED_UNAVAILABLE");
    content=item;
  }
  if(await owner()!==revisionId)fail("DRAFT_CHANGED");
  return {content,title:rev.title};
}

async function draftQuestion(dispatch,auth,quizId,uid,number,fail){
  const read=async(action,args={})=>(await dispatch(auth,{apiVersion:2,action,quizId,...args})).data;
  const {quiz,draft,items}=await read("getQuizDraft");
  if(quiz?.ownerId!==uid||quiz.lifecycle!=="active")fail("ROLE_REQUIRED");
  const itemId=draft?.itemOrder?.[number-1],slot=items?.find(x=>x.itemId===itemId);
  if(!key(itemId)||!slot)fail("INVALID_FIELDS");
  const loaded=await read("getQuizDraftItems",{itemIds:[itemId]});
  const row=loaded.items?.[0];
  if(!row||row.itemId!==itemId||row.problemId!==slot.problemId||row.problemRevisionId!==slot.problemRevisionId||
     (loaded.draftVersion!=null&&loaded.draftVersion!==draft.version))fail("DRAFT_CHANGED");
  const fresh=await read("getQuizDraft");
  if(fresh.quiz?.ownerId!==uid||fresh.quiz.lifecycle!=="active"||fresh.draft?.version!==draft.version||
     fresh.draft.itemOrder[number-1]!==itemId)fail("DRAFT_CHANGED");
  return {content:row.content,title:draft.title};
}

// A read remembers its own target. It never links a draft for editing.
export async function readQuizTurn({auth,uid,data,dispatch,store,db,storage,fail}){
  const {threadId,number,message,requestId}=data;
  if(!Number.isInteger(number)||number<1||number>100||
     typeof message!=="string"||!message.trim()||message.length>3000||
     typeof requestId!=="string"||!/^[-\w]{16,90}$/.test(requestId)||
     (threadId!=null&&(typeof threadId!=="string"||!/^[a-f0-9-]{36}$/i.test(threadId))))fail("INVALID_FIELDS");
  if(threadId)await store.getThread(uid,threadId,null,true);
  const context=!data.quizId&&threadId?(await linkDoc(db,uid,threadId).get()).data():null;
  let quizId=data.quizId??context?.lastRead?.id??context?.id;
  if(!quizId&&key(context?.importJobId)){
    const job=(await db.doc("jobs/"+context.importJobId).get()).data();
    if(job?.requestedBy===uid&&job.kind==="import"&&!job.input?.bankOnly&&!job.removed&&job.status==="succeeded")
      quizId=job.result?.quizId;
  }
  const source=data.source??context?.lastRead?.source??"draft";
  if(!key(quizId)||!["draft","published"].includes(source))fail("INVALID_FIELDS");
  const {content:c,title}=source==="published"?await publishedQuestion(db,storage,quizId,uid,number,fail):
    await draftQuestion(dispatch,auth,quizId,uid,number,fail);
  if(typeof c?.statementLatex!=="string"||!c.statementLatex.trim())fail("INVALID_FIELDS");
  const options=(c.options||[]).map((o,i)=>String.fromCharCode(65+i)+") "+o.textLatex);
  const reply=["**"+title+" · Question "+number+" ("+source+")**",c.statementLatex,...options].join("\n\n");
  if(reply.length>14000)fail("DRAFT_TOO_LONG");
  const saved=await store.saveTurn({uid,threadId,requestId,message,reply,capability:"quiz.read"});
  const ref=linkDoc(db,uid,saved.threadId);
  const assetIds=[...new Set(Object.values(c.questionAssetBindings||{}).filter(key))].slice(0,20);
  const figures=assetIds.length?{quizId,source,assetIds}:null;
  await db.runTransaction(async tx=>{
    const old=(await tx.get(ref)).data()||{};
    const relatedQuizzes=[...new Set([quizId,old.id,...(old.relatedQuizzes||[])].filter(Boolean))].slice(0,30);
    const patch={lastRead:{id:quizId,source},relatedQuizzes};
    if(figures)patch.readFigures=[{requestId,...figures},...(old.readFigures||[]).filter(f=>f.requestId!==requestId)].slice(0,30);
    tx.set(ref,patch,{merge:true});
  });
  return {...saved,reply,quiz:{id:quizId,title},source,number,figures};
}
