import {batchCount} from "../../shared/quiz-distribution.js";
import {startCapability,teacherChatHistory,mimoJobMessage} from "./mimo-chat.js";

export async function startTeacherWork(input,current,enabled){
  const {message,threadId,requestId,capability,context,image,quizSources,revisionOf}=input;
  const eligible=capability==="quiz.generate"&&!context&&!image&&!quizSources?.length&&!revisionOf&&batchCount(message);
  if(eligible&&enabled===undefined)enabled=(await teacherChatHistory("chat.list",{limit:1})).quizBatches;
  if(!current())throw Error("Conversation changed.");
  if(!eligible||!enabled)return startCapability(input);
  const plan=await teacherChatHistory("quiz.plan",{message,threadId:threadId||null});
  if(!current())throw Error("Conversation changed.");
  const lines=plan.groups.map(g=>g.count+" × "+g.topic+" · "+g.difficulty+" · "+g.type);
  const accepted=window.confirm(["Prepare "+plan.total+" questions for private review?",...lines,"",
    plan.minimum+" planned calls, up to "+plan.maxCalls+" including gap recovery.",
    "Total AI limit $"+(plan.budgetMicros/1e6).toFixed(6)+". Work can continue after you leave.",
    "Private previews expire 30 days after processing stops. Save a draft to keep your questions.",
    "Only this message is used. Cancel to revise the plan."].join("\n"));
  if(!accepted||!current())throw Error("Quiz generation cancelled before submission.");
  return teacherChatHistory("quiz.start",{message,threadId:threadId||null,requestId,digest:plan.digest});
}

export async function previewBatch(message,threadId,uid,current){
  const {version,quotaMet,accepted,total}=message.progress;
  if(!quotaMet&&!window.confirm("Review only "+accepted+" of "+total+" questions? The quiz is incomplete."))return;
  const result=await teacherChatHistory("quiz.review",{requestId:message.requestId,version,allowPartial:!quotaMet});
  if(!current()||result.threadId!==threadId&&!(message.interrupted&&result.threadId===null)||result.count!==accepted)throw Error("Review changed. Reopen the chat.");
  const key=crypto.randomUUID();
  sessionStorage.setItem("quizer.artifact."+key,JSON.stringify({uid,source:result.source,at:Date.now(),threadId:result.threadId}));
  location.assign("upload.html?artifact="+key);
}

export function quizIssue(code){
  if(["MIMO_INVALID_RESPONSE","RUN_FAILED","LANGUAGE_REQUIRED"].includes(code))
    return mimoJobMessage({diagnosticCode:code});
  return ({
    STATUS_UNAVAILABLE:"Mimo status unavailable. Only the original run is checked.",
    STATUS_REJECTED:"Mimo could not confirm this run. Check its status before resubmitting.",
    RUN_MISMATCH:"The run or workflow version did not match. Its output was rejected.",
    SUBMISSION_UNKNOWN:"Submission unconfirmed. Check Mimo before resubmitting to avoid a second charge.",
    CANCEL_UNCONFIRMED:"Local processing stopped. Mimo cancellation is unconfirmed.",
    NO_VALID_QUESTIONS:"No valid questions were returned within the retry limit.",
    DAILY_LIMIT:"Daily AI limit reached.",
    QUOTA_REJECTED:"AI request limit reached.",
    THREAD_ARCHIVED:"The conversation was archived.",
    QUIZ_TIMEOUT:"The processing window ended.",
    PLAN_CHANGED:"The approved workflow or budget changed.",
  })[code]||"";
}
