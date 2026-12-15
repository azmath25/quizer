import {parseLatex} from "./latex-parser.js";
import {imageReferences} from "./legacy-core.js";
import {latexDiagnostics} from "./latex-quality.js";

// Never treat assistant output as an executable document or publishable quiz.
export function quizArtifact(reply){
  if(typeof reply!=="string"||reply.length>14000)return null;
  const source=reply.trim().replace(/^```(?:tex|latex)?\s*\n([\s\S]*?)\n```$/i,"$1").trim();
  if(!/^\\quiztitle\{/.test(source)||!source.endsWith("\\end{problem}")||
     /\\(?:include|input|write|openout|usepackage|includegraphics|documentclass)\b/i.test(source)||
     latexDiagnostics(source).length)return null;
  try{
    const {quiz,warnings}=parseLatex(source,{filename:"generated.tex"});
    const count=quiz.questions.length;
    if(warnings?.length||!count||count>100||count!==source.match(/\\begin\{problem\}/g)?.length||
       imageReferences(quiz).length||quiz.questions.some(q=>q.answerMode!=="auto"))return null;
    return {source,title:quiz.title,count};
  }catch{return null;}
}


// A recovered artifact is explicitly partial. Never invent a missing answer,
// close an unfinished question, or skip a broken middle question. Use the
// existing strict import validator on the longest usable prefix instead.
export function recoverQuizArtifact(reply){
  const complete=quizArtifact(reply);
  if(complete)return complete;
  if(typeof reply!=="string"||!reply.trim())return null;
  // Keep the existing 14k artifact cap and 100-question limit. The extra
  // bounded window is only to recognize the opening fence / invalid suffix.
  const source=reply.slice(0,16000).trimStart()
    .replace(/^\x60{3}(?:tex|latex)?[ \t]*\r?\n/i,"");
  if(!/^\\quiztitle\{/.test(source))return null;
  const ends=[];
  // Lexical scan avoids treating commented or escaped end markers as cuts.
  const markers=/\\(?:begin|end)\{problem\}|\\[\s\S]|%[^\r\n]*/g;
  let starts=0;
  for(const m of source.matchAll(markers)){
    if(m[0]==="\\begin{problem}")starts++;
    if(starts>100||m.index>=14000)break;
    if(m[0]==="\\end{problem}"&&m.index+m[0].length<=14000)ends.push(m.index+m[0].length);
  }
  // At most 100 strict validations; normally only the last is needed.
  for(const end of ends.slice(0,100).reverse()){
    const artifact=quizArtifact(source.slice(0,end));
    if(artifact)return {...artifact,partial:true};
  }
  return null;
}
