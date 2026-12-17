import {createHash} from "node:crypto";
import {distributeQuiz} from "../../shared/quiz-distribution.js";
import {parseLatex} from "../../shared/latex-parser.js";
import {planQuiz,reserveBatch,plainQuizTitle} from "./quiz-task.js";
import {workflowPolicy} from "./workflow-policy.js";
import {MIMO_CHAT_CONFIG} from "./teacher-chat.js";

export const generationEnabled=()=>process.env.QUIZER_MIMO_QUIZ_BATCH==="true"&&process.env.QUIZER_MIMO_NEXT==="true";

export function generationPlan({uid,threadId,message},fail){
  if(!generationEnabled())fail("CAPABILITY_UNAVAILABLE");
  const policy=workflowPolicy("quiz.generate",MIMO_CHAT_CONFIG);
  const runMicros=Math.round(policy.costLimitUsd*1e6);
  let layout,manifest;
  try{
    layout=distributeQuiz(message);
    if(!layout)throw Error("Missing count");
    manifest=planQuiz({request:message,...layout,runMicros,budgetMicros:1000000,maxCalls:100});
    reserveBatch(manifest,manifest.version);
  }catch{return fail("INVALID_DISTRIBUTION");}
  const minimum=manifest.quotas.reduce((n,q)=>n+Math.ceil(q.count/manifest.batchSize),0);
  const maxCalls=Math.min(minimum+2,Math.floor(1000000/runMicros),100);
  if(maxCalls<minimum)return fail("QUIZ_BUDGET_LIMIT");
  const plan={request:message,total:layout.total,groups:manifest.quotas,runMicros,maxCalls,budgetMicros:maxCalls*runMicros};
  const transport=process.env.QUIZER_MIMO_TYPED_CHAT==="true"?"typed-v2":"legacy";
  const digest=createHash("sha256").update(JSON.stringify([uid,threadId,plan,policy,transport])).digest("hex");
  const preview={digest,total:plan.total,groups:plan.groups,minimum,maxCalls,budgetMicros:plan.budgetMicros};
  return {plan,policy,transport,preview};
}

// Reconstruct the TeX only when the teacher requests review. Check the parsed
// result against the stored questions to prevent a malformed field changing keys.
export function reviewTex(questions,title){
  const blocks=questions.map(q=>{
    const answer=q.type==="choice"?"\\begin{choices}\n"+q.options.map(o=>
      (o.id===q.answer?"\\correctchoice ":"\\choice ")+o.text).join("\n")+"\n\\end{choices}":
      "\\answer{"+q.answers.join("|")+"}";
    return ["\\begin{problem}[points="+q.points+"]",q.prompt,answer,
      "\\begin{solution}"+q.explanation+"\\end{solution}","\\end{problem}"].join("\n");
  });
  const heading=plainQuizTitle(title)||(questions.length===1?"№ 1":"№ 1–"+questions.length);
  const source="\\quiztitle{"+heading+"}\n"+blocks.join("\n");
  const parsed=parseLatex(source);
  const project=q=>JSON.stringify([q.type,q.prompt,q.points,q.options?.map(o=>o.text),q.answer,q.answers,q.explanation]);
  if(parsed.warnings.length||parsed.quiz.title!==heading||parsed.quiz.questions.length!==questions.length||
     questions.some((q,i)=>project(q)!==project(parsed.quiz.questions[i])))throw Error("REVISION_MISMATCH");
  return source;
}
