import {expiredQuiz} from "./quiz-retention.js";
import {generationPlan,generationEnabled} from "./quiz-generation.js";
import {taskContext} from "./task-context.js";
import {createHash} from "node:crypto";
import {historyPage} from "./job-history.js";
import {directImagePolicy,directImageBinding} from "./direct-image.js";
import {suggestQuestion} from "./quiz-review.js";
import {draftPlan,linkDoc,saveLink,draftLinkSnapshot} from "./draft-agent.js";
import {routeTurn,routingMetadata} from "./route-turn.js";
import {readQuizTurn} from "./quiz-read.js";
import {available,decodeRequest} from "./capabilities.js";
import {chatJobs} from "./chat-jobs.js";
/**
 * One Firebase callable, multiple teacher-only AI actions.
 * 'mimoTeacherChat' remains the only bridge to Mimo. All Neon data is
 * reached from this server, after checking Firebase role and identity.
 */
import {createTeacherChat} from "./teacher-chat.js";
import {createExtractionService,createExtractionTransport,ExtractionError} from "./extraction.js";
import {AiMemoryError,memoryDbErrorCode,sharedAiMemoryStore} from "./memory-store.js";

export class AiHubError extends Error {
  constructor(code) { super(code); this.name = "AiHubError"; this.code = code; }
}
function fail(code) { throw new AiHubError(code); }
const ACTIONS = new Set([
  "quiz.plan","quiz.start","quiz.review","quiz.delete","draft.resume","draft.partial","draft.link","draft.plan","question.suggest","draft.read","chat.route","chat.jobs","chat.related","chat.status","chat.cancel","chat.send","chat.list","chat.get","chat.update","chat.delete","job.update","job.cancel","document.create_text","document.list","document.get","document.source",
]);
const MODES = Object.freeze({
  explain:"",
  hint:"Provide hints and guiding questions, not the final answer unless explicitly requested.\n",
  check:"Check the mathematical reasoning, identify any incorrect steps, and explain why.\n",
  simplify:"Explain in simpler language using small mathematical steps.\n",
  format_latex:"Give a clearly formatted mathematical solution in LaTeX without making up facts.\n",
});
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const SAFE_UID=/^[A-Za-z0-9_-]{1,128}$/;
function object(data,keys) {
  if (!data || typeof data !== "object" || Array.isArray(data) ||
      Object.keys(data).some(key => !keys.includes(key))) fail("INVALID_FIELDS");
}
function string(value,max) {
  if (typeof value !== "string" || !value.trim() || value.length > max)
    fail("INVALID_FIELDS");
  return value.trim();
}
function uuid(value) {
  if (typeof value !== "string" || !UUID.test(value)) fail("INVALID_FIELDS");
  return value;
}
async function authorize(db,auth) {
  if (!auth || typeof auth.uid !== "string" || !SAFE_UID.test(auth.uid))
    fail("AUTH_REQUIRED");
  if (auth.token?.email_verified !== true) fail("EMAIL_UNVERIFIED");
  const role = await db.doc("roles/"+auth.uid).get();
  const value = role.exists ? role.data() : null;
  if (!value || value.aiEnabled===false || !["teacher","admin"].includes(value.role) ||
      (value.accountStatus ?? "active") !== "active") fail("ROLE_REQUIRED");
  return auth.uid;
}

export function createAiHub({
  db,dispatch,projectKey,storage,databaseUrl="",memoryStore=null,fetchImpl,now,
  createChat=createTeacherChat,
}={}) {
  if (!db?.doc || typeof db.runTransaction !== "function")
    throw new Error("Firestore dependency required");
  const sendMimo=createChat({db,projectKey,fetchImpl,now});
  const store=()=>memoryStore ?? sharedAiMemoryStore(databaseUrl);
  const jobs=chatJobs({db,store,projectKey,fetchImpl,now,fail});
  return async function handle({auth,data}) {
    const typed=data?.schema?decodeRequest(data,fail):null;
    if(typed)data=typed.request;
    // Pre-existing clients send no action and keep exactly the original contract.
    // Do not require Neon availability for that deployed-compatible path.
    if (data && typeof data === "object" && data.action === undefined)
      return sendMimo({auth,data});
    object(data,["action","digest","allowPartial","quizId","importJobId","part","version","expectedVersion","numbers","message","context","history","requestId",
      "threadId","documentId","mode","limit","title","text","before","number",
      "imageAssetId","imageJobId","archived","pinned","search","jobId","kind","removed","attachmentKind","source"]);
    if (!ACTIONS.has(data.action)) fail("INVALID_FIELDS");
    const uid=await authorize(db,auth);
    if(data.action==="quiz.plan"||data.action==="quiz.start"){
      object(data,["action","message","threadId","requestId","digest"]);
      const message=string(data.message,3000),threadId=data.threadId?uuid(data.threadId).toLowerCase():null;
      const {plan,transport,policy,preview}=generationPlan({uid,threadId,message},fail);
      if(data.action==="quiz.plan")return preview;
      if(data.digest!==preview.digest)fail("PLAN_CHANGED");
      if(typeof data.requestId!=="string"||!/^[-a-zA-Z0-9_]{16,100}$/.test(data.requestId))fail("INVALID_FIELDS");
      if(threadId&&(await store().getThread(uid,threadId,null,true)).thread?.archived)fail("THREAD_ARCHIVED");
      return jobs.start({uid,threadId,message,requestId:data.requestId,capability:"quiz.generate",
        generation:{plan,digest:preview.digest,originalThread:threadId},policy,transport});
    }
    if(data.action==="quiz.delete"){
      object(data,["action","requestId"]);
      if(typeof data.requestId!=="string"||!/^[-a-zA-Z0-9_]{16,100}$/.test(data.requestId))fail("INVALID_FIELDS");
      return jobs.deletePreview(uid,data.requestId);
    }
    if(data.action==="quiz.review"){
      object(data,["action","requestId","version","allowPartial"]);
      if(typeof data.requestId!=="string"||!/^[-a-zA-Z0-9_]{16,100}$/.test(data.requestId)||
        !Number.isInteger(data.version)||typeof data.allowPartial!=="boolean")fail("INVALID_FIELDS");
      return jobs.review(auth,data.requestId,data.version,data.allowPartial);
    }
    if(data.action==="draft.resume"){
      object(data,["action","jobId"]);
      if(typeof data.jobId!=="string"||!/^[a-f0-9]{64}$/.test(data.jobId))fail("INVALID_FIELDS");
      const ref=db.doc("mimoBatchJobs/"+data.jobId);
      return db.runTransaction(async tx=>{
        const row=(await tx.get(ref)).data();
        if(!row||row.uid!==uid||row.removed)fail("JOB_NOT_FOUND");
        if(row.target!=="quiz"||!row.autoDraft||row.importJobId||row.quizId||
           row.draftStatus!=="blocked"||row.draftLease||
           !(row.state==="ready_review"||row.partialPages?.length&&row.omittedPages?.length))fail("JOB_NOT_READY");
        tx.update(ref,{draftStatus:"pending",draftNextAt:Date.now(),draftProgressAt:Date.now(),draftErrors:0});
        return {jobId:data.jobId};
      });
    }
    if(data.action==="draft.partial"){
      object(data,["action","jobId","numbers"]);
      if(typeof data.jobId!=="string"||!/^[a-f0-9]{64}$/.test(data.jobId)||!Array.isArray(data.numbers))fail("INVALID_FIELDS");
      const ref=db.doc("mimoBatchJobs/"+data.jobId);
      return db.runTransaction(async tx=>{
        const row=(await tx.get(ref)).data();
        if(!row||row.uid!==uid||row.removed)fail("JOB_NOT_FOUND");
        if(row.state!=="attention"||row.target!=="quiz"||!row.autoDraft||row.draftStatus||row.importJobId||row.quizId)fail("JOB_NOT_READY");
        const pages=row.pages.filter(p=>p.state==="completed").map(p=>p.number);
        const omitted=row.pages.filter(p=>p.state!=="completed").map(p=>p.number);
        if(!pages.length||!omitted.length||JSON.stringify(pages)!==JSON.stringify(data.numbers))fail("JOB_NOT_READY");
        tx.update(ref,{partialPages:pages,omittedPages:omitted,draftStatus:"pending",draftNextAt:Date.now()});
        return {omitted};
      });
    }
    if(data.action==="draft.link"){
      object(data,["action","quizId","importJobId","threadId","requestId","jobId"]);
      if(data.threadId!=null)uuid(data.threadId);
      return saveLink({db,uid,data,store:store(),auth,dispatch,fail});
    }
    if(data.action==="question.suggest"){
      object(data,["action","quizId","itemId","revision","requestId","diagram"]);
      return suggestQuestion({auth,db,dispatch,send:sendMimo,fail,storage,projectKey,fetchImpl},data);
    }
    if(data.action==="draft.plan"){
      object(data,["action","quizId","numbers","message","requestId","version","expectedVersion","part"]);
      return draftPlan({auth,data,dispatch,send:sendMimo,fail});
    }
    if(data.action==="document.source"){
      object(data,["action","jobId","kind"]);
      if(typeof data.jobId!=="string"||!/^[a-f0-9]{64}$/.test(data.jobId)||!["single","batch"].includes(data.kind))fail("INVALID_FIELDS");
      const row=(await db.doc((data.kind==="batch"?"mimoBatchJobs/":"mimoExtractionJobs/")+data.jobId).get()).data();
      if(!row||row.uid!==uid||row.removed)fail("JOB_NOT_FOUND");
      const id=data.kind==="batch"?row.artifactId:row.source?.source_artifact_id;
      if(!id)fail("JOB_NOT_READY");
      const bytes=await createExtractionTransport(projectKey,fetchImpl||globalThis.fetch).original(id,row.contentType,row.digest);
      return {fileName:row.fileName,contentType:row.contentType,base64:bytes.toString("base64")};
    }
    if(data.action==="draft.read"){
      object(data,["action","quizId","threadId","number","message","requestId","source"]);
      return readQuizTurn({auth,uid,data,dispatch,store:store(),db,storage,fail});
    }
    if(data.action==="chat.route"){
      object(data,["action","message","requestId","threadId","attachmentKind"]);
      if(data.threadId!=null)uuid(data.threadId);
      return routeTurn(auth,data,sendMimo,fail,()=>routingMetadata({auth,uid,data,db,dispatch,store,linkDoc}));
    }
    if(data.action==="chat.jobs"){
      object(data,["action","before"]);
      const {docs,before}=await historyPage(db,"mimoChatJobs",uid,data.before,30,fail);
      return {...(before?{before}:{}),jobs:docs.map(snapshot=>{
        const {requestId,threadId,status,createdAt,capability,policy,archived,removed,generation,progress,diagnosticCode,expiresAt}=snapshot.data();
        return {requestId,threadId,status,createdAt,capability,archived:archived===true,removed:removed===true||expiredQuiz(snapshot.data(),now?.()??Date.now()),...(generation?{expiresAt:expiresAt??null,diagnosticCode:diagnosticCode??null,version:progress?.version??null,maxUsd:generation.plan.budgetMicros/1e6,accepted:progress?.accepted||0,total:generation.plan.total}:policy?{maxUsd:policy.costLimitUsd}:{})};
      })};
    }
    if(data.action==="chat.related"){
      object(data,["action","threadId"]);
      const thread=uuid(data.threadId);
      // Single-field thread index, then verify the authenticated owner on EVERY
      // record. No global job list, provider calls, or write on this read path.
      const snap=await db.collection("mimoChatJobs").where("threadId","==",thread).limit(100).get();
      const owned=snap.docs.map(d=>d.data()).filter(row=>row.uid===uid);
      const sources=new Set(owned.map(r=>r.imageJobId).filter(Boolean));
      if(typeof store().listThreadSourceJobs==="function")
        for(const id of await store().listThreadSourceJobs(uid,thread))sources.add(id);
      const docs=await Promise.all([...sources].filter(id=>typeof id==="string"&&/^[a-f0-9]{64}$/.test(id)).slice(0,50).map(async id=>{
        const row=(await db.doc("mimoExtractionJobs/"+id).get()).data();
        return row?.uid===uid&&!row.removed?{jobId:id,kind:"single",title:row.displayName||row.fileName||"Attached source",state:row.state,archived:row.archived===true}:null;
      }));
      const linked=(await linkDoc(db,uid,thread).get()).data();
      const batchIds=(linked?.batchJobIds||[]).filter(id=>/^[a-f0-9]{64}$/.test(id)).slice(0,20);
      const importIds=[...new Set([linked?.importJobId,...(linked?.importJobIds||[])])]
        .filter(id=>typeof id==="string"&&/^[-\w]{1,128}$/.test(id)).slice(0,20);
      const batches=await Promise.all(batchIds.map(async jobId=>{
        const j=(await db.doc("mimoBatchJobs/"+jobId).get()).data();
        if(j?.uid!==uid||j.removed)return null;
        return {jobId,kind:"batch",title:j.displayName||j.fileName||"Quiz document",state:j.state,archived:!!j.archived};
      }));
      const imports=(await Promise.all(importIds.map(async jobId=>{
        const j=(await db.doc("jobs/"+jobId).get()).data();
        if(j?.requestedBy!==uid||j.kind!=="import"||j.input?.bankOnly||j.removed)return null;
        return {jobId,status:j.status,quizId:j.status==="succeeded"?j.result?.quizId||null:null};
      }))).filter(Boolean);
      const quizIds=[...new Set([linked?.id,...imports.map(j=>j.quizId),...(Array.isArray(linked?.relatedQuizzes)?linked.relatedQuizzes:[])].filter(id=>typeof id==="string"&&/^[-\w]{1,128}$/.test(id)))].slice(0,30);
      const quizzes=await Promise.all(quizIds.map(async id=>{
        const quiz=(await db.doc("quizzes/"+id).get()).data();
        return quiz?.ownerId===uid&&quiz.lifecycle==="active"?{id,title:quiz.title||"Private quiz",active:linked?.id===id}:null;
      }));
      return {imports:imports.map(({jobId,status})=>({jobId,status})),quizzes:quizzes.filter(Boolean),jobs:owned.filter(r=>!r.removed&&["quiz.generate","quiz.audit","document.discuss"].includes(r.capability)).map(r=>({requestId:r.requestId,threadId:r.threadId,capability:r.capability,status:r.status,createdAt:r.createdAt,archived:r.archived===true})).sort((a,b)=>Number(b.createdAt)-Number(a.createdAt)),documents:[...batches,...docs].filter(Boolean),limited:snap.size===100||sources.size>50||batchIds.length===20||importIds.length===20||quizIds.length===30};
    }
    if(["chat.status","chat.cancel"].includes(data.action)){
      object(data,["action","requestId"]);
      if(typeof data.requestId!=="string"||!/^[-a-zA-Z0-9_]{16,100}$/.test(data.requestId))fail("INVALID_FIELDS");
      return jobs.read(uid,data.requestId,data.action==="chat.cancel",auth);
    }
    if (data.action === "chat.list") {
      object(data,["action","limit","archived","before","search"]);
      return {managementVersion:1,autoRoute:true,...(generationEnabled()?{quizBatches:true}:{}),...(storage&&directImagePolicy()?{directImage:true}:{}),capabilities:available,threads:await store().listThreads(uid,data.limit??25,{archived:data.archived??false,before:data.before??null,search:data.search??""})};
    }
    if (data.action === "chat.get") {
      object(data,["action","threadId","before"]);
      const result=await store().getThread(uid,uuid(data.threadId),data.before ? uuid(data.before) : null);
      const cards=(result.messages||[]).filter(m=>m.capability==="quiz.generate"&&m.role==="assistant"&&
        m.requestId&&m.content?.startsWith("Quiz review · "));
      if(cards.length){
        const jobs=await db.getAll(...cards.map(m=>db.doc("mimoChatJobs/"+createHash("sha256").update(uid+":"+m.requestId).digest("hex"))));
        jobs.forEach((snap,i)=>{
          const row=snap.data();
          if(row?.uid===uid&&row.threadId===data.threadId&&row.generation&&row.status==="completed"&&!expiredQuiz(row,now?.()??Date.now())){
            cards[i].progress=row.progress;
            cards[i].expiresAt=row.expiresAt;
          }else if(row?.uid===uid&&(row.purged||expiredQuiz(row,now?.()??Date.now())))cards[i].previewGone=true;
        });
      }
      if(!dispatch)return result;
      const linked=(await linkDoc(db,uid,data.threadId).get()).data();
      if(linked?.readFigures?.length)for(const m of result.messages||[]){
        if(m.capability==="quiz.read"&&m.role==="assistant"){
          const figure=linked.readFigures.find(f=>f.requestId===m.requestId);
          if(figure)m.figures=figure;
        }
      }
      if(data.before)return result;
      if(linked?.importJobId){
        const job=(await db.doc("jobs/"+linked.importJobId).get()).data();
        if(job?.requestedBy!==uid||job.kind!=="import"||job.input?.bankOnly||["failed","cancelled"].includes(job.status))return result;
        if(job.status!=="succeeded"||!job.result?.quizId)return {...result,pendingDraft:true};
        const quiz=(await db.doc("quizzes/"+job.result.quizId).get()).data();
        if(quiz?.ownerId!==uid||quiz.lifecycle!=="active")return result;
        linked.id=job.result.quizId;
      }
      if(!linked?.id)return result;
      try{
        if(linked.version!==undefined){
          const [quiz,draft]=await Promise.all(["","/drafts/current"].map(async suffix=>
            (await db.doc("quizzes/"+linked.id+suffix).get()).data()));
          if(quiz&&quiz.ownerId===uid&&quiz.lifecycle==="active"&&draft?.version===linked.version)
            return {...result,linked:{id:linked.id,title:linked.title,version:linked.version,issues:linked.issues||[]}};
        }
        const fresh=await draftLinkSnapshot({auth,uid,dispatch,fail},linked.id,linked.issues);
        return {...result,linked:fresh};
      }catch{
        // A removed or inaccessible draft must not lock the conversation.
        return {...result,draftUnavailable:true};
      }
    }
    if (data.action === "chat.update") {
      object(data,["action","threadId","title","archived","pinned"]);
      const {action,threadId,...patch}=data;
      return {thread:await store().updateThread(uid,uuid(threadId),patch)};
    }
    if (data.action === "chat.delete") {
      object(data,["action","threadId"]);
      return jobs.deleteThread(uid,uuid(data.threadId));
    }
    if(data.action==="job.cancel"){
      object(data,["action","jobId","kind"]);
      if(!["single","batch"].includes(data.kind)||typeof data.jobId!=="string"||!/^[a-f0-9]{64}$/.test(data.jobId))fail("INVALID_FIELDS");
      const batch=data.kind==="batch",ref=db.doc((batch?"mimoBatchJobs/":"mimoExtractionJobs/")+data.jobId);
      const row=(await ref.get()).data();
      if(!row||row.uid!==uid||row.removed)fail("JOB_NOT_FOUND");
      if(row.state==="cancelled")return {state:"cancelled"};
      if(row.draftStatus||row.importJobId||row.quizId||!["running","submitted","attention","budget_exhausted","processing"].includes(row.state))fail("JOB_NOT_READY");
      const remoteId=batch?row.mimoDocumentId:row.runId;
      if(!remoteId||(batch&&row.orchestrator!=="mimo"))fail("JOB_NOT_READY");
      const transport=createExtractionTransport(projectKey,fetchImpl);
      const result=await (batch?transport.cancelDocument(remoteId):transport.cancelRun(remoteId));
      if(result?.id!==remoteId||result.status!=="cancelled")fail("MIMO_INVALID_RESPONSE");
      await db.runTransaction(async tx=>{
        const live=(await tx.get(ref)).data();
        if(!live||live.uid!==uid||(batch?live.mimoDocumentId:live.runId)!==remoteId)fail("JOB_NOT_READY");
        if(live.draftStatus||live.importJobId||live.quizId||["completed","ready_review"].includes(live.state))fail("JOB_NOT_READY");
        tx.update(ref,{state:"cancelled",error:null,updatedAt:new Date().toISOString(),...(batch?{needsAttentionPolling:false,pages:(live.pages||[]).map(p=>p.state==="completed"?p:{...p,state:"cancelled",retryBlocked:true})}:{})});
      });
      return {state:"cancelled"};
    }
    if (data.action === "job.update") {
      object(data,["action","jobId","kind","title","archived","removed"]);
      if(!["single","batch","chat"].includes(data.kind)||typeof data.jobId!=="string"||(data.kind==="chat"?!/^[-a-zA-Z0-9_]{16,100}$/.test(data.jobId):!/^[a-f0-9]{64}$/.test(data.jobId)))fail("INVALID_FIELDS");
      const patch={};
      if(Object.hasOwn(data,"title")){if(data.kind==="chat")fail("INVALID_FIELDS");patch.displayName=string(data.title,160);}
      for(const key of ["archived","removed"])if(Object.hasOwn(data,key)){if(typeof data[key]!=="boolean")fail("INVALID_FIELDS");patch[key]=data[key];}
      if(!Object.keys(patch).length)fail("INVALID_FIELDS");
      const ref=db.doc(data.kind==="chat"?"mimoChatJobs/"+createHash("sha256").update(uid+":"+data.jobId).digest("hex"):(data.kind==="batch"?"mimoBatchJobs/":"mimoExtractionJobs/")+data.jobId);
      return db.runTransaction(async tx=>{
        const row=await tx.get(ref);
        if(!row.exists||row.data()?.uid!==uid||row.data().purged)fail("JOB_NOT_FOUND");
        if(data.kind==="chat"&&row.data().requestId!==data.jobId)fail("JOB_NOT_FOUND");
        if(patch.removed===true&&(Number.isFinite(row.data().draftNextAt)||
          ["starting","queued","running","submitted","accepted","pending","processing","waiting_for_review"].includes(data.kind==="chat"?row.data().status:row.data().state)))fail("JOB_ACTIVE");
        tx.update(ref,patch);
        return {updated:true};
      });
    }
    if (data.action === "document.list") {
      object(data,["action","limit"]);
      return {documents:await store().listDocuments(uid,data.limit??20)};
    }
    if (data.action === "document.get") {
      object(data,["action","documentId"]);
      return {document:await store().getDocument(uid,uuid(data.documentId))};
    }
    if (data.action === "document.create_text") {
      object(data,["action","title","text"]);
      return await store().createTextDocument({
        uid,title:string(data.title,160),text:string(data.text,20000),
      });
    }

    // All model features share one approved Mimo workflow; no direct provider,
    // browser-selected model, binary upload, or new API gateway is introduced.
    object(data,["action","message","context","history","requestId",
      "threadId","documentId","mode","imageAssetId","imageJobId"]);
    const input=string(data.message,3000);
    const mode=data.mode??"explain";
    if (!Object.hasOwn(MODES,mode)) fail("INVALID_FIELDS");
    const message=MODES[mode]+input;
    if (message.length>3000) fail("INVALID_FIELDS");
    const requestId=string(data.requestId,100);
    let history=Array.isArray(data.history)?data.history:[];
    let context=typeof data.context === "string"?data.context:"",summary="";
    const evidence=[context];
    if (context.length>4000) fail("CONTEXT_TOO_LONG");
    const threadId=data.threadId ? uuid(data.threadId) : null;
    const documentId=data.documentId ? uuid(data.documentId) : null;
    const imageJobId=data.imageJobId??null;
    const imageAssetId=data.imageAssetId??null;
    if(imageJobId!==null&&
      (typeof imageJobId!=="string"||!/^[a-f0-9]{64}$/.test(imageJobId)))
      fail("INVALID_FIELDS");
    if(imageAssetId!==null&&
      (typeof imageAssetId!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(imageAssetId)))
      fail("INVALID_FIELDS");
    let vision=null;
    if(imageAssetId&&!imageJobId&&typed?.binding.id!=="image.understand")fail("INVALID_IMAGE_ASSET");
    if(imageAssetId){
      const img=await db.doc("assets/"+imageAssetId).get();
      if(!img.exists||img.data()?.ownerId!==uid||
        img.data()?.kind!=="image"||img.data()?.status!=="ready")
        fail("INVALID_IMAGE_ASSET");
      if(!imageJobId)vision=directImageBinding({uid,assetId:imageAssetId,asset:img.data(),storage,projectKey,fetchImpl,fail});
    }
    if(imageJobId){
      // The text-only chat model is given a bounded summary of a real,
      // owner-authorized vision extraction, never a fake claim that it saw
      // raw image pixels. The original photo stays in a private asset.
      const extraction=createExtractionService({db,projectKey,fetchImpl,now});
      const job=await extraction.status({auth,data:{jobId:imageJobId}});
      if(job.state!=="completed"||!job.page)fail("DOCUMENT_NOT_READY");
      const description=JSON.stringify(job.page.questions.map(q=>({
        statement:q.statement_latex,options:q.options,
        figure:q.figure_description,answer:q.answer,
      })));
      evidence.push("Visible mathematics extracted from the user-attached source page:\n"+description);
    }

    let quizSources=typed?.quizSources,visible=[];
    if (threadId) {
      const thread=await store().getThread(uid,threadId,null,!typed?.revisionOf&&!quizSources);
      if(thread.thread?.archived)fail("THREAD_ARCHIVED");
      if(!typed?.revisionOf)summary=thread.thread?.memorySummary||"";
      const summarized=Number(thread.thread?.memoryTurnCount||0);
      visible=Array.isArray(thread.messages)?thread.messages:[];
      if(typed?.revisionOf){
        const index=visible.findIndex(m=>m.role==="user"&&m.requestId===typed.revisionOf);
        if(index<0)fail("INVALID_FIELDS");
        visible=visible.slice(0,index);
        if(typed.binding.id==="quiz.generate")quizSources=await jobs.quizSourcesFor(uid,threadId,typed.revisionOf);

      }
      // Retain at least the latest pair for continuity even when all earlier
      // turns have been compacted. Never trust a browser-supplied transcript.
      const unsummarized=Math.max(2, Math.min(4,
        2*Math.max(0,Number(thread.thread?.turnCount||0)-summarized)));
      history=visible.filter(m=>m.capability!=="quiz.read").slice(-unsummarized);
    }
    if (documentId) {
      const document=await store().getDocument(uid,documentId);
      if (document.status!=="text_ready") fail("DOCUMENT_NOT_READY");
      evidence.push("Document: "+document.title+"\n"+document.text);
    }
    if(!quizSources){
      const binding=vision||typed?.binding;
      ({context,history}=taskContext({message,capability:binding?.id,
        instruction:binding?.instruction,evidence,history,summary},fail));
    }

    if(typed){
      const {revisionOf}=typed,binding=vision||typed.binding;
      if(quizSources){
        // Resolve references against this owner's thread. Selection excludes
        // unrelated history and summary, including answers from other turns.
        const selected=quizSources.map(ref=>{
          const row=visible.find(m=>m.requestId===ref.requestId&&m.role===ref.role);
          if(!row?.content)fail("INVALID_FIELDS");
          return row.content;
        });
        history=[];
        context=binding.instruction+"\nSelected sources in order:\n"+selected.join("\n---\n");
        if(context.length>9000||Buffer.byteLength(JSON.stringify({message,authorized_context:context,recent_history:[]}))>11000)
          fail("INVALID_FIELDS");
      }
      return jobs.start({uid,threadId,requestId,message:input,imageAssetId,imageJobId,capability:typed.binding.id,revisionOf,...(quizSources?{quizSources}:{})},
        ()=>sendMimo({auth,data:{message,context,history,requestId}},binding),{context:data.context,documentId});
    }
    const answer=await sendMimo({auth,data:{message,context,history,requestId}});
    try {
      const saved=await store().saveTurn({
        uid,threadId,requestId,message:input,reply:answer.reply,runId:answer.runId,
        imageAssetId,imageJobId,
      });
      return {...answer,...saved};
    } catch {
      // A paid model call can have COMPLETED despite a Neon outage. Preserve
      // the real answer and DO NOT prompt the browser to resend it.
      return {...answer,threadId:threadId??null,saved:false,
        warningCode:"MEMORY_UNAVAILABLE"};
    }
  };
}

export function aiHubErrorCode(error) {
  if (error instanceof AiHubError || error instanceof AiMemoryError || error instanceof ExtractionError)
    return error.code;
  return memoryDbErrorCode(error);
}
