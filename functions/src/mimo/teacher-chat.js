import {MAX_REPLY_CHARS} from "./reply-limit.js";
import {workflowPolicy} from "./workflow-policy.js";
/**
 * Isolated, teacher-only proof-of-concept:
 * Firebase Auth + Firestore teacher role -> Mimo published chat workflow.
 * Only this server module can access the Mimo project API key.
 * No quiz/attempt records, confidential grading keys, or files are read.
 */
import { createHash, randomUUID } from "node:crypto";
import { createMimoClient } from "./client.js";

export const MIMO_CHAT_CONFIG = Object.freeze({
  origin: "https://mimo-execution-993130348924.europe-west1.run.app",
  workflowId: "c_mw4j0tz4_mpyp7v",
  version: 1,
  costLimitUsd: 0.05,
});
const REQUEST_ID = /^[a-zA-Z0-9_-]{16,100}$/;
export const MAX_PER_MINUTE = 4;
export const MAX_PER_DAY = 250;
const LIMITS_COLLECTION = "mimoTeacherChatLimits";

export class TeacherChatError extends Error {
  constructor(code) { super(code); this.name = "TeacherChatError"; this.code = code; }
}
function fail(code) { throw new TeacherChatError(code); }
function boundedString(value, max, allowEmpty = false) {
  if (typeof value !== "string" || value.length > max ||
      (!allowEmpty && !value.trim())) fail("INVALID_FIELDS");
  return value;
}
function validatePayload(data,binding) {
  if (!data || typeof data !== "object" || Array.isArray(data) ||
      Object.keys(data).some(key => !["message","history","context","requestId"].includes(key)))
    fail("INVALID_FIELDS");
  const message = boundedString(data.message, 3000).trim();
  const context = boundedString(data.context ?? "", ["quiz.generate","draft.plan","question.suggest"].includes(binding?.id)?9000:4000, true).trim();
  const history = data.history ?? [];
  if (!Array.isArray(history) || history.length > 8) fail("INVALID_FIELDS");
  const previous = history.map(entry => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry) ||
        Object.keys(entry).some(k => !["role","content"].includes(k)) ||
        !["user","assistant"].includes(entry.role)) fail("INVALID_FIELDS");
    return { role: entry.role, content: boundedString(entry.content, 1200).trim() };
  });
  if (typeof data.requestId !== "string" || !REQUEST_ID.test(data.requestId))
    fail("INVALID_FIELDS");
  // Gemini implicitly reuses matching token prefixes. Put the authorized
  // source and chronological history ahead of the changing user turn.
  // Batch generation, plans, routing and released results already send a
  // fixed server instruction first, followed by their variable payload.
  const original = JSON.stringify({message,recent_history:previous,authorized_context:context});
  const fixedInstruction = binding?.parent ||
    ["draft.plan","chat.route","results.explain"].includes(binding?.id);
  const input = fixedInstruction ? original :
    JSON.stringify({authorized_context:context,recent_history:previous,message});
  if (Buffer.byteLength(input, "utf8") > 11000) fail("INVALID_FIELDS");
  return { requestId: data.requestId, input, original };
}
function authorize(auth, role, binding) {
  if (typeof auth?.uid !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(auth.uid))
    fail("AUTH_REQUIRED");
  if (auth.token?.email_verified !== true) fail("EMAIL_UNVERIFIED");
  if (!role || role.aiEnabled===false || !(binding?.id==="results.explain"?["student"]:["teacher","admin"]).includes(role.role) ||
      (role.accountStatus ?? "active") !== "active")
    fail("ROLE_REQUIRED");
  return auth.uid;
}
function requireReply(result) {
  if (result.status !== "completed") fail("MIMO_NOT_COMPLETED");
  const reply = result.output?.exports?.reply;
  if (typeof reply !== "string" || !reply.trim() || reply.length > MAX_REPLY_CHARS)
    fail("MIMO_INVALID_RESPONSE");
  return reply;
}

/** Dependency-injected to test without live paid model calls. */
export function createTeacherChat({
  db, projectKey, fetchImpl = globalThis.fetch, now = () => Date.now(),
} = {}) {
  if (!db?.doc || typeof db.runTransaction !== "function")
    throw new Error("Firestore dependency required");
  return async function teacherChat({auth, data},binding=null) {
    // Input and config preflight never touch remote APIs.
    const body = validatePayload(data,binding);
    if (typeof auth?.uid !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(auth.uid))
      fail("AUTH_REQUIRED");
    if (auth.token?.email_verified !== true) fail("EMAIL_UNVERIFIED");
    const policy=workflowPolicy(binding?.id||"chat.general",binding||MIMO_CHAT_CONFIG);
    const client = createMimoClient({
      useTypedChat:binding?.uploadImage?false:binding?.execution==="background"?process.env.QUIZER_MIMO_TYPED_CHAT==="true":
        process.env.QUIZER_MIMO_TYPED_INTERACTIVE==="true",
      ...MIMO_CHAT_CONFIG, ...policy,projectKey, fetchImpl, timeoutMs: 95000,
    });
    const roleDoc = await db.doc("roles/" + auth.uid).get();
    const uid = authorize(auth, roleDoc.exists ? roleDoc.data() : null,binding);

    // Atomic daily and rolling-minute quota. No network I/O in the transaction.
    const fingerprint = input => createHash("sha256").update(input+(binding?.imageIdentity||"")).digest("hex");
    const digest = fingerprint(body.input);
    const quotaRef = db.doc(LIMITS_COLLECTION + "/" + uid);
    const current = now();
    const sync=binding?.execution!=="background",guard=db.doc("mimoChatGuards/"+uid),lease=randomUUID();
    const replayOriginal = await db.runTransaction(async tx => {
      const snap = await tx.get(quotaRef);
      const old = snap.exists ? snap.data() : {};
      if(binding?.parent){
        const owner=(await tx.get(guard)).data(),parent=(await tx.get(binding.parent)).data();
        if(owner?.requestId!==binding.parentRequest||parent?.uid!==uid||!parent.generation||
          parent.requestId!==binding.parentRequest||!["running","waiting_for_review"].includes(parent.status))
          fail("CHAT_BUSY");
      }
      if(sync){
        const active=(await tx.get(guard)).data();
        if(active?.syncUntil>current)fail("CHAT_BUSY");
        if(active?.requestId){const other=(await tx.get(db.doc("mimoChatJobs/"+createHash("sha256").update(uid+":"+active.requestId).digest("hex")))).data();if(other?.uid===uid&&["starting","running"].includes(other.status))fail("CHAT_BUSY");}
      }
      const day = new Date(current).toISOString().slice(0, 10);
      const value = old.day === day ? old : {day, count:0, requests:{}, recent:[]};
      const previous = value.requests ?? {};
      if (Object.hasOwn(previous, body.requestId)) {
        // Reuse the exact pre-upgrade payload for an existing reservation.
        // Never retry a changed request under the same idempotency key.
        const legacy = previous[body.requestId] !== digest;
        if (legacy && previous[body.requestId] !== fingerprint(body.original)) fail("REQUEST_ID_CONFLICT");
        if(sync)tx.set(guard,{syncLease:lease,syncUntil:current+150000});
        return legacy;
      }
      const recent = (Array.isArray(value.recent) ? value.recent : [])
        .filter(ms => typeof ms === "number" && ms <= current && current - ms < 60000);
      if (recent.length >= MAX_PER_MINUTE || value.count >= MAX_PER_DAY)
        fail("RATE_LIMITED");
      if(sync)tx.set(guard,{syncLease:lease,syncUntil:current+150000});
      tx.set(quotaRef, {
        day, count: value.count + 1,
        requests: {...previous, [body.requestId]:digest},
        recent: [...recent, current],
      });
    });
    try {
      const imageArtifactId=binding?.uploadImage?await binding.uploadImage():null;
      const visualReview=binding?.id==="question.suggest"&&!!imageArtifactId;
      let result = await client.start({imageArtifactId,
        uid, requestId: body.requestId, input: replayOriginal ? body.original : body.input, background: visualReview||binding?.execution==="background",
      });
      if(visualReview){
        const deadline=Date.now()+80000;
        while(["queued","started","running"].includes(result.status)&&Date.now()<deadline){
          await new Promise(resolve=>setTimeout(resolve,1500));
          result=await client.getRun({runId:result.runId});
        }
      }
      if(binding?.execution==="background")return {runId:result.runId,policy,...(result.transport?{transport:result.transport}:{})};
      return {reply: requireReply(result), runId: result.runId};
    } catch (error) {
      if (error instanceof TeacherChatError) throw error;
      const codes = new Set([
        "MIMO_NOT_CONFIGURED","MIMO_PROJECT_NOT_AUTHORIZED",
        "MIMO_OUTCOME_UNKNOWN","MIMO_RATE_LIMITED",
        "MIMO_WORKFLOW_OR_RUN_NOT_FOUND","MIMO_INVALID_RESPONSE","MIMO_NOT_COMPLETED",
      ]);
      fail(codes.has(error?.code) ? error.code : "MIMO_UNAVAILABLE");
    } finally {
      if(sync)await db.runTransaction(async tx=>{const row=(await tx.get(guard)).data();if(row?.syncLease===lease)tx.set(guard,{syncUntil:0});}).catch(()=>{});
    }
  };
}
