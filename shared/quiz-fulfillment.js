import {parseLatex} from "./latex-parser.js";
import {requestedCount} from "./quiz-intent.js";

// Keep signs, variable case, digits and exponents intact. Strip only presentation
// commands. Similarity beyond these rules is a review decision.
export function questionKey(prompt){
  return prompt.normalize("NFC").replace(/−/gu,"-")
    .replace(/\\(?:left|right)\b/g,"").replace(/\\(?:dfrac|tfrac)\b/g,"\\frac")
    .replace(/\\[!,;:]/g," ").replace(/\s+/gu," ").trim()
    .replace(/\s*([=+*/^<>−-])\s*/gu,"$1");
}

export function quizProgress(artifact,message){
  const {quiz}=parseLatex(artifact.source,{filename:"generated.tex"});
  const seen=new Map(),duplicates=[];
  for(const [index,q] of quiz.questions.entries()){
    const key=questionKey(q.prompt);
    if(seen.has(key))duplicates.push({number:index+1,prior:seen.get(key)});
    else seen.set(key,index+1);
  }
  const requested=requestedCount(message);
  const unique=seen.size;
  const missing=requested===null?null:Math.max(0,requested-unique);
  const review=!!artifact.partial||duplicates.length>0||requested!==null&&requested!==artifact.count;
  return {requested,unique,missing,duplicates,review};
}

export function progressText(progress){
  const {requested,unique,duplicates,missing}=progress;
  const parts=[];
  if(requested!==null)parts.push(unique+" / "+requested+" distinct questions");
  if(missing)parts.push(missing+" missing");
  if(requested!==null&&unique>requested)parts.push((unique-requested)+" extra");
  if(duplicates.length)parts.push("Review repeated prompts: "+duplicates.map(d=>"Q"+d.number+" ≈ Q"+d.prior).join(", "));
  return parts.join(" · ");
}
