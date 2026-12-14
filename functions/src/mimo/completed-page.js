import {compareCandidates} from "./document-quality.js";
/**
 * Interpret Mimo's published PDF output contract for Quizer.
 *
 * Current workflow v1 exports:
 * - extracted_page_json: FIRST-PASS vision extraction (mandatory, nonempty)
 * - verified_page_json: independent visual QA (may be empty or invalid)
 *
 * The QA result can improve a page, but it can never erase an otherwise
 * schema-valid extraction. Any missing/invalid/mismatched QA is explicitly
 * marked as needing teacher review. For older already-completed runs whose
 * export was incorrectly sourced from QA, salvage the stored first-pass
 * checkpoint without resubmitting a paid job.
 */
import {ExtractionContractError,validateExtractedPage}
  from "../../shared/mimo-extraction.js";

const MAX_EXPORT_CHARS=250000;
export const EMPTY_VERIFY_REVIEW_REASON=
  "Independent AI verification returned no visible output; check every question against the original page.";
export const INVALID_VERIFY_REVIEW_REASON=
  "Independent AI verification was invalid or differed from the first pass; compare all questions to the original page.";

function invalid(){
  throw new ExtractionContractError("Completed run has no usable extraction");
}

function decodePage(content){
  if(typeof content!=="string"||!content.trim()||content.length>MAX_EXPORT_CHARS)invalid();
  const wrapped=content.match(/^\s*\x60\x60\x60(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n\x60\x60\x60\s*$/i);
  const obj=JSON.parse(wrapped?wrapped[1]:content);
  if(!obj||typeof obj!=="object"||Array.isArray(obj))invalid();
  return obj;
}
function answerKey(value){
  if(!value||typeof value!=="object"||Array.isArray(value))return null;
  const rows=Object.entries(value);
  if(!rows.length||rows.length>100||rows.some(([n,v])=>!(/^[1-9]\d{0,2}$/.test(n))||!(v===null||typeof v==="string"&&/^[A-L]$/.test(v))))return null;
  return Object.fromEntries(rows);
}
function existingPrintedKey(output){
  const note=output?.nodes?.input?.result?.content;
  if(typeof note!=="string")return null;
  const title=note.match(/^\s*(?:cavab\s+açar[ıi]|answer\s+key|answers)\s*$/im);
  if(!title)return null;
  const suffix=note.slice(title.index+title[0].length);
  if(/^\s*[A-E]\)/m.test(suffix))return null;
  const rows=[...suffix.matchAll(/(?:^|\s)([1-9]\d{0,2})\s*[.)]\s*([A-L]|—|–|-|\?)(?=\s|$)/g)];
  if(rows.length<3||new Set(rows.map(x=>x[1])).size!==rows.length)return null;
  return answerKey(Object.fromEntries(rows.map(x=>[x[1],/^[A-L]$/.test(x[2])?x[2]:null])));
}
function validatedPage(content,source){
  if(typeof content!=="string"||!content.trim()||
    content.length>MAX_EXPORT_CHARS)invalid();
  const obj=decodePage(content);
  const {answer_key,...raw}=obj;
  if(answer_key!==undefined&&(!answerKey(answer_key)||raw.questions?.length!==0))invalid();
  const page=validateExtractedPage(raw,source);
  if(page.quality_status==="fail")invalid();
  // Some model outputs encode a visual newline as the *literal* characters
  // backslash+n (e.g. "$x=2$\\nWhat..."). Convert that narrow prose
  // separator while preserving real TeX macros such as \\nu and \\nabla.
  const questions=page.questions.map(q=>({
    ...q,
    statement_latex:q.statement_latex.replace(/\\n(?=\s|[A-Z])/g,"\n"),
  }));
  return {...page,questions};
}

function reviewOnly(page,reason,recoveredFromCheckpoint=false){
  const marked=validateExtractedPage({
    schema:page.schema,
    quality_status:"review_required",
    questions:page.questions.map(q=>({
      ...q,
      review_required:true,
      review_reasons:[...q.review_reasons.slice(0,19),reason],
    })),
  },page.source);
  return {
    page:marked,recoveredFromCheckpoint,verificationUnusable:true,
  };
}

function samePrintedQuestions(first,verified){
  if(first.questions.length!==verified.questions.length)return false;
  return first.questions.every((item,i)=>
    item.printed_number===verified.questions[i].printed_number);
}

export function completedPageForReview(run,source,{contentType=null}={}){
  if(run?.status!=="completed")invalid();
  const output=run.output;
  const final=output?.exports?.extracted_page_json;
  // A printed answer key is document metadata, not a set of bogus questions.
  // Recover the old key-only page from its original embedded-text checkpoint.
  if(contentType==="application/pdf"){
    let key=existingPrintedKey(output);
    if(!key){try{const raw=decodePage(final);if(raw.questions?.length===0)key=answerKey(raw.answer_key);}catch{}}
    if(key){
      const page=validateExtractedPage({schema:"mimo.extracted_page.v1",quality_status:"pass",questions:[]},source);
      return {page,answerKey:key,recoveredFromCheckpoint:true,verificationUnusable:false};
    }
  }
  if(typeof final!=="string"||final.length>MAX_EXPORT_CHARS)invalid();

  // Historical broken v1 runs used verify as the export source.
  // This is recoverable ONLY if the final verifier was truly empty and an
  // immutable completed first-pass text checkpoint exists.
  if(!final.trim()){
    const verify=output?.nodes?.verify;
    const extract=output?.nodes?.extract;
    if(verify?.status!=="completed"||verify?.result?.kind!=="text"||
       typeof verify?.result?.content!=="string"||
       verify.result.content.trim()!==""||
       extract?.status!=="completed"||extract?.result?.kind!=="text")
      invalid();
    const recovered=validatedPage(extract.result.content,source);
    if(!recovered.questions.length)invalid();
    return reviewOnly(recovered,EMPTY_VERIFY_REVIEW_REASON,true);
  }

  const exports=output?.exports||{};
  let first;
  try{first=validatedPage(final,source);}catch(error){
    // A schema-valid verifier can rescue a malformed or incomplete first pass.
    // Missing math/empty choices are not repaired with invented placeholders.
    const recovered=validatedPage(exports.verified_page_json,source);
    if(!recovered.questions.length)throw error;
    return reviewOnly(recovered,INVALID_VERIFY_REVIEW_REASON,true);
  }
  // Only a matching explicit pass from BOTH passes may establish an empty page.
  // Standalone images must actually have a compiled PNG, never a fabricated question.
  if(!first.questions.length){
    const verified=validatedPage(exports.verified_page_json,source);
    if(verified.questions.length)return reviewOnly(verified,INVALID_VERIFY_REVIEW_REASON,true);
    if(first.quality_status!=="pass"||verified.quality_status!=="pass"||verified.questions.length)invalid();
    const diagram=output?.nodes?.compile_png?.status==="completed";
    if(contentType!=="application/pdf"&&!diagram)invalid();
    return {page:verified,recoveredFromCheckpoint:false,verificationUnusable:false};
  }
  if(!Object.prototype.hasOwnProperty.call(exports,"verified_page_json")){
    // Old releases exported their QA result in extracted_page_json.
    return {page:first,recoveredFromCheckpoint:false,verificationUnusable:false};
  }

  const verification=exports.verified_page_json;
  if(typeof verification!=="string"||verification.length>MAX_EXPORT_CHARS)invalid();
  if(!verification.trim())
    return reviewOnly(first,EMPTY_VERIFY_REVIEW_REASON);

  let verified;
  try{verified=validatedPage(verification,source);}
  catch{
    // The first-pass result remains available, but MUST be manually checked.
    return reviewOnly(first,INVALID_VERIFY_REVIEW_REASON);
  }
  if(!samePrintedQuestions(first,verified))
    return reviewOnly(first,INVALID_VERIFY_REVIEW_REASON);

  // Independent QA is a candidate correction, NEVER teacher approval.
  // Every question is still pending explicit review in Quizer.
  return {page:compareCandidates(first,verified),recoveredFromCheckpoint:false,verificationUnusable:false};
}
