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
