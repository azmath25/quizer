/**
 * Browser transport for the existing teacher-only Firebase callable.
 * Credential, workflow selection, quotas, and role checks are enforced server-side.
 * No automatic retries: an uncertain response can already have incurred a charge.
 */
import { getFirebaseServices, getSession } from "../firebase-client.js";

export function canUseMimoTeacherChat(session = getSession()) {
  return !!(
    session?.roleResolved && session?.capabilities?.ai!==false &&
    session?.accountStatus === "active" &&
    session?.user?.uid &&
    session.user.emailVerified === true &&
    (session?.capabilities?.teach === true || session?.capabilities?.admin === true)
  );
}


export const MIMO_RETRY_MESSAGE = "Xəta baş verdi. Yenidən cəhd edin.";
export const MIMO_PENDING_MESSAGE = "Nəticə hələ məlum deyil. Bir az gözləyin.";

// Keep local form feedback, but never display transport identifiers, including
// the diagnostic text cached by earlier versions of the floating assistant.
export function chatNotice(text) {
  if (typeof text!=="string" || !text) return MIMO_RETRY_MESSAGE;
  if (/^The (?:previous Mimo request was interrupted|request may have reached Mimo)/i.test(text)) return MIMO_PENDING_MESSAGE;
  if (/^Mimo (?:did not complete|returned an empty)|request reference|(?:run|request)[ _-]?id\b|\bAI run .*inspect request/i.test(text)
    || /\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/i.test(text))
    return MIMO_RETRY_MESSAGE;
  return text;
}

export function mimoJobMessage({status,diagnosticCode}) {
  if (diagnosticCode === "LANGUAGE_REQUIRED") return "Quiz hansı dildə olsun? Sorğuya dili əlavə edin.";
  if (status === "cancelled") return "Generation stopped.";
  if (status === "waiting_for_review") return "Waiting for Mimo review.";
  if (["queued","starting","running"].includes(status) || diagnosticCode === "SUBMISSION_UNKNOWN")
    return MIMO_PENDING_MESSAGE;
  return MIMO_RETRY_MESSAGE;
}

export function mimoChatErrorMessage(error) {
  const reason = String(error?.details?.reason || error?.details?.code || "");
  const code = String(error?.code || "").replace(/^functions\//, "");
  if(reason==="INVALID_DISTRIBUTION")return "Check the topic counts. Try 30 questions: 10 easy algebra, 20 hard geometry.";
  if(reason==="QUIZ_BUDGET_LIMIT")return "This plan exceeds the generation budget. Use fewer groups or questions.";
  if(reason==="PLAN_CHANGED")return "The plan changed. Review it again before starting.";
  if(reason==="CONTEXT_TOO_LONG")return "The selected source exceeds the prompt budget. Choose a shorter excerpt or fewer questions. Nothing was sent to Mimo.";
  if(reason==="CHAT_BUSY")return "Another AI job is running. Inspect Jobs before sending again.";
  if (reason === "RATE_LIMITED") {
    return "Quizer limit reached (4 requests per minute or 250 per UTC day). Please try later.";
  }
  if (reason === "MIMO_RATE_LIMITED") return "Bir az sonra yenidən cəhd edin.";
  if (reason === "MIMO_OUTCOME_UNKNOWN") return MIMO_PENDING_MESSAGE;
  if (reason === "MIMO_INVALID_RESPONSE" || reason === "MIMO_NOT_COMPLETED") return MIMO_RETRY_MESSAGE;
  if (reason === "MIMO_PROJECT_NOT_AUTHORIZED") {
    return "This project's chat workflow is not authorized. Please contact an administrator.";
  }
  if (code === "unauthenticated" || code.startsWith("auth/")) {
    return "Your sign-in session has expired. Sign in again to continue.";
  }
  if (code === "permission-denied" || reason === "TEACHER_ONLY" || reason === "UNAUTHORIZED") {
    return "Verified teacher or administrator access is required for this chat.";
  }
  return MIMO_RETRY_MESSAGE;
}

export async function sendTeacherChatMessage({
  message, context = "", history = [], requestId = crypto.randomUUID(), threadId = null,
  imageJobId = null, imageAssetId = null,
} = {}) {
  const before = getSession();
  if (!canUseMimoTeacherChat(before)) {
    throw Object.assign(new Error("Verified teacher access is required."), {
      code: before?.user?.uid ? "functions/permission-denied" : "functions/unauthenticated",
    });
  }
  const text = String(message || "").trim();
  if (!text || text.length > 3000) throw new Error("The message must contain 1–3000 characters.");
  if (typeof requestId !== "string" || !requestId || requestId.length > 128) {
    throw new Error("Invalid request reference.");
  }
  // Defense-in-depth only. The server owns all access and quota enforcement.
  const boundedHistory = (Array.isArray(history) ? history : [])
    .filter((item) => item && (item.role === "user" || item.role === "assistant"))
    .slice(-8)
    .map((item) => ({role: item.role, content: String(item.content || "").slice(0, 1200)}));
  if(String(context||"").length>4000)throw Error("Select a shorter source. The context exceeds 4,000 characters.");
  const payload = {
    action: "chat.send",
    ...(threadId ? {threadId} : {}),
    ...(imageJobId ? {imageJobId} : {}),
    ...(imageAssetId ? {imageAssetId} : {}),
    message: text,
    context: String(context || ""),
    history: boundedHistory,
    requestId,
  };
  const services = await getFirebaseServices();
  const current = getSession();
  if (!canUseMimoTeacherChat(current) || current.epoch !== before.epoch ||
      current.user.uid !== before.user.uid) {
    throw Object.assign(new Error("Session changed."), {code: "functions/unauthenticated"});
  }
  const callable = services.functionsSDK.httpsCallable(services.functions, "mimoAiHub", {
    timeout: 115000,
  });
  const response = await callable(payload); // exactly one call; deliberately no retry
  const after = getSession();
  if (!canUseMimoTeacherChat(after) || after.epoch !== before.epoch ||
      after.user.uid !== before.user.uid) {
    throw Object.assign(new Error("Session changed."), {code: "functions/unauthenticated"});
  }
  const data = response?.data;
  if (typeof data?.reply !== "string" || !data.reply.trim()) {
    throw Object.assign(new Error("No response."), {code: "functions/unavailable"});
  }
  return {reply: data.reply, runId: data.runId,
    threadId: data.threadId || null, saved: data.saved === true,
    warningCode: data.warningCode || null};
}

/** Safe, actionable history diagnostics. Never expose backend URLs, credentials or SQL. */
export function mimoHistoryErrorMessage(error) {
  const code=String(error?.code||"").replace(/^functions\//,"");
  const reason=String(error?.details?.reason||"");
  if(reason==="JOB_ACTIVE")return "Cancel the active quiz generation in Jobs before deleting this conversation.";
  if(reason==="CONTEXT_TOO_LONG")return mimoChatErrorMessage(error);
  if(reason==="DRAFT_CHANGED")return "The draft has changed. Reopen the draft and check the question number before asking again.";
  if(reason==="DRAFT_TOO_LONG")return "Please request fewer questions at once. Include the question numbers.";
  if(reason==="THREAD_NOT_FOUND")return "This conversation is no longer available to this account.";
  if(code==="not-found")return "Saved-chat service is not available. The Firebase mimoAiHub function may not be deployed.";
  if(reason==="MEMORY_NOT_CONFIGURED")return "Saved-chat database is not connected to the AI Studio Cloud Function.";
  if(reason==="MEMORY_DB_PERMISSION_DENIED")return "Saved-chat database access is denied. An administrator needs to check the history-schema permissions.";
  if(reason==="MEMORY_DB_AUTH_FAILED")return "Saved-chat database credentials were rejected. An administrator needs to check the server database secret.";
  if(reason==="MEMORY_DB_SCHEMA_MISMATCH")return "Saved-chat database schema does not match the application. An administrator needs to check the migration.";
  if(reason==="MEMORY_DB_UNAVAILABLE")return "Saved-chat database is temporarily unreachable. Retry loading history when the connection is restored.";
  if(reason==="EMAIL_UNVERIFIED")return "Verify your email address to use saved conversations.";
  if(reason==="ROLE_REQUIRED"||code==="permission-denied")
    return "Your account does not have permission to read teacher AI conversations.";
  if(reason==="AUTH_REQUIRED"||code==="unauthenticated")
    return "Sign in again to load your saved conversations.";
  if(code==="deadline-exceeded"||code==="unavailable")
    return "The saved-chat service is temporarily unreachable. No messages were deleted.";
  if(code==="internal")
    return "The saved-chat service returned an internal error. Please check the mimoAiHub Firebase function logs.";
  return "Saved chats could not be loaded. No existing conversations were deleted.";
}

/** Owner-scoped, server-authenticated history shared by AI Studio and Ask AI popups. */
export async function teacherChatHistory(action, options = {}) {
  if (!["quiz.plan","quiz.start","quiz.review","quiz.delete","draft.resume","draft.partial","draft.link","draft.plan","question.suggest","draft.read","chat.route","chat.status","chat.cancel","chat.jobs","chat.related","chat.list", "chat.get", "chat.update", "chat.delete", "job.update", "job.cancel","document.source"].includes(action)) throw new Error("Unknown history operation");
  const before = getSession();
  if (!canUseMimoTeacherChat(before)) throw new Error("Verified teacher access is required.");
  const services = await getFirebaseServices();
  if(before.epoch!==getSession().epoch||before.user.uid!==getSession().user?.uid)throw new Error("Your session changed.");
  const fn = services.functionsSDK.httpsCallable(services.functions, "mimoAiHub", {timeout:["chat.status","quiz.review","draft.plan","question.suggest","chat.route","document.source"].includes(action)?105000:30000});
  const result = await fn({action,...options});
  const after = getSession();
  if (before.epoch !== after.epoch || before.user.uid !== after.user?.uid ||
      !canUseMimoTeacherChat(after)) throw new Error("Your session changed.");
  return result.data;
}

// Typed calls never accept a provider, price or workflow identifier.
export async function startCapability({message,capability,requestId,threadId,revisionOf,image,context,quizSources}){
  const before=getSession();
  if(!canUseMimoTeacherChat(before))throw Error("Verified teacher access required.");
  const services=await getFirebaseServices();
  const current=()=>getSession().epoch===before.epoch&&getSession().user?.uid===before.user.uid&&canUseMimoTeacherChat();
  if(!current())throw Error("Account changed.");
  const inputs=[{name:"message",type:"text",value:message}];
  if(quizSources?.length)inputs.push({name:"questions",type:"chat_messages",refs:quizSources});
  if(context)inputs.push({name:"context",type:"latex",value:context});
  if(image)inputs.push({name:"diagram",type:"image",job_id:image.jobId,asset_id:image.assetId||null});
  const call=services.functionsSDK.httpsCallable(services.functions,"mimoAiHub",{timeout:115000});
  const result=await call({schema:"quizer.ai.request.v1",capability,request_id:requestId,
    thread_id:threadId,revision_of:revisionOf||null,inputs});
  if(!current())throw Error("Account changed.");
  return result.data;
}
