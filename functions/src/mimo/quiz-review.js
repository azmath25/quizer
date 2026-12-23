import {createHash} from "node:crypto";
import {createMimoClient} from "./client.js";
import {MIMO_CHAT_CONFIG} from "./teacher-chat.js";
import {authorizeExtractionRole} from "./extraction.js";
import {imageUpload} from "./direct-image.js";

const policy={workflowId:"qnext_quiz_audit",version:3,costLimitUsd:0.10};
const hash=value=>createHash("sha256").update(value).digest("hex");
const validId=v=>typeof v==="string"&&/^[-\w]{1,128}$/.test(v);
const bounded=(v,n)=>typeof v==="string"&&v.trim()&&v.length<=n;
const invalid=()=>{throw Error("MIMO_INVALID_RESPONSE");};
const parse=reply=>{
  if(!bounded(reply,60000))invalid();
  const data=JSON.parse(reply.trim().replace(/^`{3}(?:json)?\s*([\s\S]+?)\s*`{3}$/i,"$1"));
  if(!data||Array.isArray(data)||typeof data!=="object")invalid();
  return data;
};

function question(row,number){
  const {content:c,grading:g}=row;
  const options=c.options.map(o=>o.textLatex);
  const right=c.options.findIndex(o=>o.id===g.correctOptionId);
  return {number,statement:c.statementLatex,options,points:row.points,
    key:right>=0?String.fromCharCode(65+right):g.acceptedAnswers?.length?g.acceptedAnswers:null,
    solution:g.explanationLatex||undefined};
}

// Read private saved data only. No client-provided prompt, answer, storage path or model.
async function snapshot({auth,dispatch,fail},quizId,selection){
  const read=async(action,args={})=>(await dispatch(auth,{apiVersion:2,action,quizId,...args})).data;
  const {quiz,draft,items,questions}=await read("getQuizDraft",selection?{}:{includeContent:true});
  if(quiz.ownerId!==auth.uid||quiz.lifecycle!=="active")fail("ROLE_REQUIRED");
  const order=draft.itemOrder;
  const ids=selection?[selection.itemId]:order;
  if(!ids.length||ids.length>100)fail("DRAFT_SELECTION_LIMIT");
  const pins=new Map(items.map(r=>[r.itemId,r.problemRevisionId]));
  if(selection&&(!order.includes(selection.itemId)||pins.get(selection.itemId)!==selection.revision))fail("DRAFT_CHANGED");
  const rows=[...(questions||[])];
  if(!questions)for(let i=0;i<ids.length;i+=20){
    const page=await read("getQuizDraftItems",{itemIds:ids.slice(i,i+20)});
    if(page.draftVersion!=null&&page.draftVersion!==draft.version)fail("DRAFT_CHANGED");
    rows.push(...page.items);
  }
  const selected=ids.map(id=>{
    const row=rows.find(r=>r.itemId===id);
    if(!row?.grading||!row.content||!pins.has(id)||row.problemRevisionId!==pins.get(id))fail("DRAFT_CHANGED");
    return row;
  });
  return {version:draft.version,rows:selected,questions:selected.map(row=>question(row,order.indexOf(row.itemId)+1))};
}

export function parseSuggestion(reply,source){
  const p=parse(reply);
  if(!bounded(p.reason,1800))invalid();
  const result={reason:p.reason};
  for(const field of ["statement","solution","tikz"]){
    if(p[field]==null)continue;
    if(!bounded(p[field],field==="tikz"?12000:10000))invalid();
    result[field]=p[field];
  }
  if(p.options!=null){
    if(!source.options.length||!Array.isArray(p.options)||p.options.length!==source.options.length||
      p.options.some(o=>!bounded(o,10000)))invalid();
    result.options=p.options;
  }
  if(p.key!=null){
    if(!bounded(p.key,500)||(source.options.length&&(!/^[A-L]$/.test(p.key)||p.key.charCodeAt(0)-65>=source.options.length)))invalid();
    result.key=p.key;
  }
  const aliases=text=>[...text.matchAll(/\\includegraphics(?:\[[^\]]*\])?\s*\{([^}]+)\}|\[Diagram required\]/g)].map(m=>m[1]||m[0]).sort().join("\n");
  for(const field of ["statement","solution"])if(result[field]&&aliases(result[field])!==aliases(source[field]||""))invalid();
  if(result.options?.some((o,i)=>aliases(o)!==aliases(source.options[i])))invalid();
  return result;
}

export async function suggestQuestion(deps,data){
  const {auth,db,send,fail}=deps;
  const {quizId,itemId,revision,requestId,diagram}=data;
  if(![quizId,itemId,revision,requestId].every(validId)||requestId.length<16||
    (diagram!=null&&!bounded(diagram,180)))fail("INVALID_FIELDS");
  const {rows,questions}=await snapshot(deps,quizId,{itemId,revision});
  const source=questions[0];
  const binding={...policy,id:"question.suggest",execution:"interactive"};
  if(diagram!=null){
    const assets=rows[0].content.questionAssetBindings;
    if(!assets||!Object.hasOwn(assets,diagram)||!validId(assets[diagram]))fail("INVALID_IMAGE_ASSET");
    const assetId=assets[diagram],asset=(await db.doc("assets/"+assetId).get()).data();
    if(!asset)fail("INVALID_IMAGE_ASSET");
    Object.assign(binding,imageUpload({...deps,uid:auth.uid,assetId,asset}));
  }
  const context=JSON.stringify({question:source,attachedDiagram:diagram||null});
  if(context.length>9000||Buffer.byteLength(JSON.stringify(context))>10000)fail("DRAFT_TOO_LONG");
  const {reply}=await send({auth,data:{requestId:"suggest_"+hash(JSON.stringify([auth.uid,quizId,itemId,revision,requestId,diagram])),
    message:"suggest",context}},binding);
  try{return parseSuggestion(reply,source);}catch{fail("MIMO_INVALID_RESPONSE");}
}

export function parseReport(reply,count){
  const p=parse(reply);
  if(!Array.isArray(p.checked)||p.checked.length!==count||new Set(p.checked).size!==count||
    p.checked.some(n=>!Number.isInteger(n)||n<1||n>count)||
    !Array.isArray(p.findings)||p.findings.length>count+1)invalid();
  const findings=p.findings.map(({number,issue,fix})=>{
    if(!Number.isInteger(number)||number<0||number>count||!bounded(issue,700)||!bounded(fix,700))invalid();
    return {number,issue,fix};
  });
  if(Buffer.byteLength(JSON.stringify(findings))>48000)invalid();
  return {count,findings};
}

// One paid run per finished extraction. Replays use exactly the same document
// key, and Mimo's document guard includes this run in the page/retry ledger.
export async function finalCheck(job,deps){
  const {db,account,projectKey,fetchImpl}=deps;
  const state=job.finalCheck;
  const stop=status=>({status});
  const fail=code=>{throw Error(code);};
  if(job.removed||job.target!=="quiz"||!job.quizId||job.omittedPages?.length||job.state!=="ready_review")
    return stop("skipped");
  const native=job.orchestrator==="mimo";
  if(native?(!job.mimoDocumentId||job.totalUsd!==1):
    !(job.contentType?.startsWith("image/")&&job.reservedUsd>0&&job.reservedUsd+policy.costLimitUsd<=Math.min(1,job.totalUsd)))
    return stop("budget");
  const user=await account(job.uid);
  if(user.disabled||user.uid!==job.uid||!user.emailVerified)return stop("skipped");
  const auth={uid:user.uid,token:{email_verified:true,email:user.email||""}};
  await authorizeExtractionRole(db,auth);
  const client=createMimoClient({...MIMO_CHAT_CONFIG,...policy,projectKey,fetchImpl});
  let result,meta;
  if(state.runId){
    if(state.polls>=15)return stop("unavailable");
    result=await client.getRun({runId:state.runId});
    if(result.runId!==state.runId)invalid();
    meta={...state,polls:state.polls+1};
  }else{
    const {questions,version}=await snapshot({...deps,auth,fail},job.quizId);
    const input=JSON.stringify({message:"audit",authorized_context:{questions,
      extractionFlags:job.qualityIssues||[],missingFigures:job.missingFigures||[]}});
    if(Buffer.byteLength(input)>180000)return stop("too_large");
    result=await client.startFinalCheck({input,documentId:native?job.mimoDocumentId:null,jobId:job.jobId});
    meta={version,count:questions.length,runId:result.runId,polls:0};
  }
  if(["started","running","queued","interrupted"].includes(result.status))return {...meta,status:"running"};
  if(result.status!=="completed")return stop(/budget|cost_limit/i.test(result.output?.error_code||"")?"budget":"unavailable");
  const report=parseReport(result.output?.exports?.reply,meta.count);
  return {status:"complete",version:meta.version,...report};
}
