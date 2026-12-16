import {assembleQuiz,assembleAttempt} from "./saved-quiz.js";
import {HttpsError} from "firebase-functions/v2/https";
import {authorizeExtractionRole} from "./extraction.js";
import {makeQuizPdfSource} from "./quiz-pdf-source.js";

// The private TeX services explicitly require trusted administrators.
// Never grant raw TeX execution to ordinary teachers or students.
const PROJECT_NUMBER="993130348924";
function compilerOrigin(kind){
  const name=kind==="tikz"?"mimo-compiler":"mimo-pdf-compiler";
  const configured=kind==="tikz"?process.env.QUIZER_TIKZ_COMPILER_URL:process.env.QUIZER_PDF_COMPILER_URL;
  const fallback="https://"+name+"-"+PROJECT_NUMBER+".europe-west1.run.app";
  const url=new URL(configured||fallback);
  const legacy=new RegExp("^"+name+"-[a-z0-9-]+\\.a\\.run\\.app$");
  if(url.protocol!=="https:"||url.username||url.password||url.port||url.pathname!=="/"||url.search||url.hash||
    !(url.hostname===new URL(fallback).hostname||legacy.test(url.hostname)))throw new HttpsError("failed-precondition","Private compiler configuration is invalid.");
  return url.origin;
}
async function identity(origin){
  const url="http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience="+encodeURIComponent(origin)+"&format=full";
  const response=await fetch(url,{headers:{"Metadata-Flavor":"Google"},redirect:"error",signal:AbortSignal.timeout(5000)});
  if(!response.ok)throw new HttpsError("unavailable","Compiler service identity unavailable.");
  const token=await response.text();
  if(!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw new HttpsError("unavailable","Compiler service identity unavailable.");
  return token;
}
export async function compileAdminDocument(db,{auth,data}){
  if(!auth?.uid||auth.token?.email_verified!==true)throw new HttpsError("unauthenticated","Verified administrator login required.");
  const role=(await db.doc("roles/"+auth.uid).get()).data();
  if(role?.role!=="admin"||(role.accountStatus??"active")!=="active")throw new HttpsError("permission-denied","Administrator-only private compiler.");
  if(!data||typeof data!=="object"||Object.keys(data).some(k=>!["kind","source","engine","dpi"].includes(k)))throw new HttpsError("invalid-argument","Invalid compiler request.");
  const {kind,source}=data,engine=data.engine??"xelatex",dpi=data.dpi??160;
  if(!["pdf","tikz"].includes(kind)||typeof source!=="string"||!source.trim()||
    Buffer.byteLength(source)>(kind==="pdf"?256000:64000)||!["xelatex","pdflatex"].includes(engine)||
    !Number.isInteger(dpi)||dpi<72||dpi>600)throw new HttpsError("invalid-argument","Invalid source or compiler settings.");
  return compileTrustedDocument(db,{auth,kind,source,engine,dpi,images:{}});
}

// Students may only select a finished attempt. Draft and structured exports remain teacher-only.
export async function compileQuizPdf(db,{auth,data},dispatch,bucket){
  if(data && Object.hasOwn(data,"attemptId")){
    try{data=await assembleAttempt(data,{auth,dispatch,db,bucket});}
    catch{throw new HttpsError("failed-precondition","This submitted quiz or its diagrams are unavailable.");}
  }else{
    try{await authorizeExtractionRole(db,auth,{requireAI:false});}catch{throw new HttpsError("permission-denied","Verified teacher access required.");}
    if(data?.quizId!==undefined){
      try{data=await assembleQuiz(data,{auth,dispatch,db,bucket});}
      catch{throw new HttpsError("failed-precondition","Saved quiz or diagram unavailable. Reopen the latest draft.");}
    }
  }
  let doc;
  try{doc=makeQuizPdfSource(data);}catch(error){throw new HttpsError("invalid-argument",error.message);}
  return compileTrustedDocument(db,{auth,kind:"pdf",source:doc.source,engine:"xelatex",dpi:160,images:doc.images,lineMap:doc.lineMap});
}
// A private compiler error may contain quiz content or infrastructure details.
// Match only job.tex line numbers against server-generated field boundaries.
async function compilerFailure(response,lineMap){
  const generic=new HttpsError("invalid-argument","LaTeX compilation failed. Check the source and required packages.");
  if(!lineMap?.length)return generic;
  const reader=response.body?.getReader();
  if(!reader)return generic;
  try{
    const chunks=[];
    let bytes=0;
    for(;;){
      const {value,done}=await reader.read();
      if(done)break;
      if((bytes+=value.byteLength)>12288){await reader.cancel();return generic;}
      chunks.push(value);
    }
    const {detail}=JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if(typeof detail!=="string")return generic;
    const match=detail.match(/(?:^|\s|\/)job\.tex:(\d{1,6}):/m)||detail.match(/^l\.(\d{1,6})\s/m);
    const line=Number(match?.[1]);
    const field=lineMap.find(f=>f.first<=line&&line<=f.last);
    if(!field)return generic;
    const issue=/undefined control sequence/i.test(detail)?"Unsupported command":
      /missing character/i.test(detail)?"Unsupported character":
      /missing \$ inserted|bad math environment/i.test(detail)?"Check math delimiters":"Check the LaTeX near this field";
    return new HttpsError("invalid-argument","Question "+field.question+" · "+field.field+": "+issue+".",
      {reason:"PDF_LATEX_FIELD",question:field.question,field:field.field});
  }catch{return generic;}
  finally{reader.releaseLock();}
}
async function compileTrustedDocument(db,{auth,kind,source,engine,dpi,images,lineMap}){
  const origin=compilerOrigin(kind);
  const quota=db.doc("mimoCompilerLimits/"+auth.uid),now=Date.now(),day=new Date(now).toISOString().slice(0,10);
  await db.runTransaction(async tx=>{
    const snap=await tx.get(quota),old=snap.data()||{};
    const recent=(Array.isArray(old.recent)?old.recent:[]).filter(v=>Number.isFinite(v)&&v<=now&&now-v<60000);
    const count=old.day===day?Number(old.count||0):0;
    if(recent.length>=6||count>=100)throw new HttpsError("resource-exhausted","Compiler quota reached.");
    tx.set(quota,{day,count:count+1,recent:[...recent,now]});
  });
  const token=await identity(origin);
  let response;
  try{response=await fetch(origin+(kind==="pdf"?"/compile":"/png"),{method:"POST",redirect:"error",
    headers:{Authorization:"Bearer "+token,"Content-Type":kind==="pdf"?"application/json":"text/plain",...(kind==="tikz"?{"X-Mimo-PNG-DPI":String(dpi)}:{})},
    body:kind==="pdf"?JSON.stringify({source,engine,images}):source,signal:AbortSignal.timeout(100000)});
  }catch{throw new HttpsError("unavailable","Private compiler unavailable or timed out.");}
  if(response.status===422||response.status===400)throw await compilerFailure(response,lineMap);
  if(!response.ok)throw new HttpsError("unavailable","Private compiler is not ready or access has not been configured.");
  const type=kind==="pdf"?"application/pdf":"image/png",limit=kind==="pdf"?16000000:8000000;
  if(response.headers.get("content-type")?.split(";")[0]!==type||
    (kind==="pdf"&&response.headers.get("X-Mimo-TeX-Engine")!==engine))throw new HttpsError("data-loss","Unexpected compiler output.");
  const reader=response.body?.getReader();if(!reader)throw new HttpsError("data-loss","Compiler returned no output.");
  let size=0;const chunks=[];
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw new HttpsError("resource-exhausted","Compiler output too large.");}chunks.push(Buffer.from(value));}}
  finally{reader.releaseLock();}
  const bytes=Buffer.concat(chunks),magic=kind==="pdf"?Buffer.from("%PDF-"):Buffer.from([137,80,78,71,13,10,26,10]);
  if(!bytes.subarray(0,magic.length).equals(magic))throw new HttpsError("data-loss","Invalid compiler output.");
  return {contentType:type,base64:bytes.toString("base64"),engine:kind==="pdf"?engine:null};
}
