import {appendQuizFigures,readFigures} from "./quiz-read-figures.js";
import {api} from "../services/api.js";
import {editFromChat,findDraft} from "../services/chat-draft.js";
import {collectProposal} from "../services/draft-plan.js";
import {uploadAsset} from "../services/assets.js";
import {submitMimoExtraction,readMimoExtraction,MAX_MIMO_FILE_BYTES} from "../services/mimo-extraction.js";
import { getSession } from "../firebase-client.js";
import {
  canUseMimoTeacherChat, mimoChatErrorMessage, teacherChatHistory,
} from "../services/mimo-chat.js";
import {startTeacherWork} from "../services/quiz-generation.js";
import {
  prepareFloatingAssistantRequest, isUncertainAssistantError,
} from "../services/floating-assistant-chat.js";
import { renderChatMarkdown, typesetChatMarkdown } from "./ai-chat-markdown.js";
import { e, icon, dialog, confirmDialog, toast } from "./ui.js";
import { snipPageContent } from "./page-snip.js";
import { snip } from "./snip.js";
import { typeset, clearMath } from "./math-content.js";

const KEY = "mathquiz.assistant.mimo.v1";
let root, log, form, input, fileList, state, pendingFiles, busy;
let mountedUid = null, generation = 0;
let disposeDock = () => {};
let openPanel = null;
let refreshContext = () => {};

const fresh = () => ({ open: false, messages: [], threadId: null, context: "", contextTitle: "" });
const load = () => {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY + "." + mountedUid));
    if (!saved || !Array.isArray(saved.messages)) return fresh();
    const messages = saved.messages.slice(-60).filter(m =>
      m && ["user", "assistant"].includes(m.role) && typeof m.text === "string"
    ).map(m => ({
      role: m.role, text: m.text.slice(0, 14000),
      confirmed: m.confirmed === true, figures: readFigures(m.figures),
      error: m.error === true,
      runId: typeof m.runId === "string" ? m.runId.slice(0, 128) : null,
      requestId: typeof m.requestId === "string" ? m.requestId.slice(0, 100) : null,
    }));
    // A reload can interrupt a billable request. Never silently imply that an
    // unanswered message failed or resend it without reconciliation.
    const last = messages.at(-1);
    if (last?.role === "user" && !last.confirmed && last.requestId) {
      messages.push({
        role: "assistant", error: true, confirmed: false,
        text: "The previous Mimo request was interrupted in this browser. " +
          "It may have reached the model; do not resend automatically. " +
          "Request reference: " + last.requestId,
      });
    }
    return {open: saved.open === true, messages: messages.slice(-60),
      context: typeof saved.context === "string" ? saved.context.slice(0,4000) : "",
      contextTitle: typeof saved.contextTitle === "string" ? saved.contextTitle.slice(0,160) : "",
      threadId: typeof saved.threadId === "string" && /^[a-f0-9-]{36}$/i.test(saved.threadId)
        ? saved.threadId : null};
  } catch { return fresh(); }
};
const save = () => {
  if (!mountedUid || !state) return;
  try { sessionStorage.setItem(KEY + "." + mountedUid, JSON.stringify(state)); }
  catch { /* local history is optional; the AI request must not be retried */ }
};

export function mountAssistant(session) {
  const allowed = canUseMimoTeacherChat(session);
  if (!allowed) {
    generation++;
    disposeDock();
    disposeDock = () => {};
    if(root)clearMath(root);
    root?.remove();
    root = null;
    openPanel = null;
    mountedUid = null;
    state = null;
    pendingFiles = [];
    busy = false;
    return;
  }
  if (root && mountedUid === session.user.uid) return;
  if (root) {
    generation++;
    disposeDock();
    clearMath(root);
    root.remove();
    root = null;
  }
  mountedUid = session.user.uid;
  generation++;
  if (!document.querySelector("link[data-ai-css]")) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "assets/css/assistant.css?v=18";
    link.dataset.aiCss = "";
    document.head.append(link);
  }
  state = load();
  pendingFiles = [];
  busy = false;
  root = document.createElement("div");
  root.id = "ai-assistant";
  root.innerHTML = `<div class="ai-dock" aria-label="Floating assistant toolbar"><button class="ai-dock-handle" type="button" aria-label="Move assistant toolbar; arrow keys also work" title="Drag to move · arrow keys to reposition">⠿</button><button class="ai-fab" type="button" aria-label="Open AI assistant" aria-expanded="false"><span aria-hidden="true">✦</span><span class="ai-fab-text">Assistant</span></button><button class="ai-fab ai-snip-fab" type="button" aria-label="Snip visible page text or mathematics" title="Select page text and LaTeX · no screen sharing">${icon("snip")}</button><button class="ai-fab ai-pixel-fab" type="button" aria-label="Crop browser-tab screenshot" title="Visual snip · browser tab permission required">${icon("crop")}</button></div><aside class="ai-panel" role="dialog" aria-label="AI assistant" hidden><header class="ai-head"><strong>Mimo</strong><div class="ai-head-actions"><button class="icon-button" type="button" data-ai="snip-page" aria-label="Snip visible page text or mathematics" title="Snip page content · no permission">${icon("snip")}</button><button class="icon-button" type="button" data-ai="snip" aria-label="Crop browser-tab screenshot" title="Visual snip · browser tab permission">${icon("crop")}</button><a class="icon-button" data-ai="open-studio" href="ai.html" aria-label="Open saved chat in AI Studio" title="View saved conversation">${icon("external")}</a><button class="icon-button" type="button" data-ai="reset" aria-label="New chat" title="New chat">${icon("plus")}</button><button class="icon-button" type="button" data-ai="close" aria-label="Close assistant">${icon("close")}</button></div></header><span class="ai-grip ai-grip--w" data-grip="w" role="separator" aria-orientation="vertical" aria-label="Resize width (drag or use arrow keys, double-click to reset)" tabindex="0"></span><span class="ai-grip ai-grip--n" data-grip="n" role="separator" aria-orientation="horizontal" aria-label="Resize height (drag or use arrow keys, double-click to reset)" tabindex="0"></span><span class="ai-grip ai-grip--nw" data-grip="nw" aria-hidden="true"></span><details class="ai-context" hidden><summary></summary><div class="ai-context-body"></div></details><div class="ai-log" aria-live="polite"></div>
  <div class="ai-progress" hidden>
    <span class="ai-typing" aria-hidden="true"><i></i><i></i><i></i></span>
    <span role="status"></span>
    <button type="button" data-ai="stop" hidden>Stop</button>
  </div><form class="ai-composer"><div class="ai-files"></div><div class="ai-row"><button class="ai-attach" type="button" aria-label="Attach PDF or image" title="Attach PDF or image">${icon("attach")}</button><input type="file" accept=".pdf,image/png,image/jpeg" hidden><textarea rows="1" placeholder="Ask Mimo…" maxlength="3000" aria-label="Message"></textarea><button class="button primary small" type="submit">Send</button></div><div class="ai-footnote"><label><span class="sr-only">Workflow</span><select data-ai-mode><option value="auto">Auto</option><option value="math.solve">Solve</option><option value="math.hint">Hint</option><option value="math.proof_review">Proof review</option><option value="quiz.generate">Quiz</option><option value="problem.generate">Problem design</option><option value="quiz.audit">Quiz audit</option><option value="latex.check">LaTeX</option></select></label><a href="ai.html?mode=jobs">AI runs ↗</a></div></form></aside>`;
  document.body.append(root);
  log = root.querySelector(".ai-log");
  form = root.querySelector("form");
  input = form.querySelector("textarea");
  fileList = root.querySelector(".ai-files");
  const fab = root.querySelector(".ai-fab"),
    panel = root.querySelector(".ai-panel");
  const setOpen = (open) => {
    state.open = open;
    panel.hidden = !open;
    fab.setAttribute("aria-expanded", String(open));
    root.classList.toggle("is-open", open);
    save();
    if (open) {
      input.dispatchEvent(new Event("input"));
      input.focus({ preventScroll: true });
    } else if (panel.contains(document.activeElement)) fab.focus({preventScroll:true});
  };
  openPanel = setOpen;
  refreshContext = () => {
    const ctx=root.querySelector(".ai-context");
    ctx.hidden=!state.context;
    ctx.querySelector("summary").textContent=state.contextTitle||"Problem context";
    const body=ctx.querySelector(".ai-context-body");
    body.textContent=state.context;
    ctx.open=false;
    const link=root.querySelector("[data-ai=open-studio]");
    link.href=state.threadId?"ai.html?thread="+encodeURIComponent(state.threadId):"ai.html";
  };
  refreshContext();
  initResize(panel);
  disposeDock = initDockDrag(root.querySelector(".ai-dock"));
  const ownerGeneration = generation;
  const active = () => generation === ownerGeneration && root?.isConnected;
  const appendClip = async () => {
    try {
      const clipped = await snipPageContent();
      if (!active()) return;
      if (!clipped) {
        toast("No visible text found there. For diagrams, use Visual snip.", { tone: "info" });
        return;
      }
      const accepted = await dialog({
        title: "Add selected page material?",
        body: '<p class="muted small">Review the exact text and math extracted from your selection. Nothing is submitted automatically.</p><pre class="ai-clip-preview">' +
          e(clipped) + '</pre>',
        confirm: "Add to message",
      });
      if (!accepted) return;
      if (!active()) return;
      setOpen(true);
      input.value = [input.value.trim(), "Selected material:\n" + clipped]
        .filter(Boolean).join("\n\n");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.focus({ preventScroll: true });
    } catch (error) {
      toast(error?.message || "Could not select page material.", { tone: "error" });
    }
  };
  const appendPixel = async () => {
    document.documentElement.classList.add("ai-capture-in-progress");
    try {
      const file = await snip();
      if (!file || !active()) return;
      if (file.size > 4194304) {
        toast("Image is too large to attach (4 MiB limit).", { tone: "error" });
        return;
      }
      pendingFiles=[file];
      drawFiles();
      setOpen(true);
      toast("Screenshot attached. Send to ask Mimo about it.", { tone: "info" });
    } catch (error) {
      toast(error?.message || "Visual snip unavailable. Use the text snip instead.", { tone: "error" });
    } finally {
      document.documentElement.classList.remove("ai-capture-in-progress");
    }
  };
  root.querySelector(".ai-snip-fab").onclick = appendClip;
  root.querySelector(".ai-pixel-fab").onclick = appendPixel;
  root.querySelector('[data-ai="snip-page"]').onclick = appendClip;
  root.querySelector('[data-ai="snip"]').onclick = appendPixel;
  fab.onclick = () => setOpen(!state.open);
  root.querySelector("[data-ai=close]").onclick = () => setOpen(false);
  const studioLink=root.querySelector("[data-ai=open-studio]");
  const updateStudioLink=()=>{studioLink.href=state.threadId
    ?"ai.html?thread="+encodeURIComponent(state.threadId):"ai.html";};
  updateStudioLink();
  root.querySelector("[data-ai=reset]").onclick = async () => {
    if (busy) return;
    if (
      (state.messages.length || input.value || pendingFiles.length || state.context) &&
      !(await confirmDialog(
        "Start a new chat?",
        "This clears the local messages, attachment and draft. Saved chats remain in AI Studio.",
        "New chat",
      ))
    )
      return;
    if (!active() || busy) return;
    pendingFiles = [];
    drawFiles();
    input.value = "";
    input.dispatchEvent(new Event("input"));
    input.focus({preventScroll:true});
    state.messages = [];
    state.threadId = null;
    state.context = "";
    state.contextTitle = "";
    refreshContext();
    updateStudioLink();
    save();
    render();
  };
  root.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && state.open) setOpen(false);
  });
  const picker = form.querySelector("input[type=file]");
  form.querySelector(".ai-attach").onclick = () => picker.click();
  picker.onchange = (event) => {
    const file=event.target.files?.[0];
    if(!active())return;
    if(file){const pdf=file.type==="application/pdf"||/\.pdf$/i.test(file.name);if(file.size> (pdf?MAX_MIMO_FILE_BYTES:4194304)||(!pdf&&!["image/png","image/jpeg"].includes(file.type)))toast("Choose a PDF up to 8 MiB or PNG/JPEG up to 4 MiB.",{tone:"error"});else pendingFiles=[file];}
    event.target.value = "";
    drawFiles();
  };
  input.addEventListener("input", () => {
    if(panel.hidden)return;
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight, 120) + "px";
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing && !busy) {
      event.preventDefault();
      form.requestSubmit();
    }
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    send({ prompt: input.value.trim(), files: pendingFiles });
  });
  log.addEventListener("click", onLogClick);
  render();
  setOpen(state.open);
}

// Problem-level Ask AI opens the same resizable assistant; a different
// problem gets a fresh thread so unrelated conversation history is not sent.
export function openContextAssistant({title="Ask AI",context=""}={}) {
  const session=getSession();
  if(!canUseMimoTeacherChat(session)){toast("Verified teacher access required.",{tone:"info"});return;}
  mountAssistant(session);
  if(!root||!openPanel)return;
  const next=String(context||"");
  if(next.length>4000){toast("Select a shorter excerpt. This context exceeds 4,000 characters.",{tone:"error"});return;}
  if(busy){openPanel(true);toast("A reply is in progress. Open the problem again after it finishes.",{tone:"info"});return;}
  if(next!==state.context){
    state.messages=[];state.threadId=null;state.context=next;
    state.contextTitle=String(title).slice(0,160);
    pendingFiles=[];drawFiles();input.value="";
    refreshContext();save();render();
  }
  openPanel(true);
  return {close:()=>openPanel?.(false)};
}

function drawFiles() {
  fileList.innerHTML = pendingFiles
    .map(
      (f, i) =>
        `<span class="ai-chip"><span>${e(f.name)}</span><button type="button" data-rm="${i}" aria-label="Remove ${e(f.name)}">${icon("close")}</button></span>`,
    )
    .join("");
  fileList.querySelectorAll("[data-rm]").forEach(
    (b) =>
      (b.onclick = () => {
        pendingFiles.splice(Number(b.dataset.rm), 1);
        drawFiles();
      }),
  );
}

async function send({ prompt, files = [] }) {
  if (busy) return;
  const file=files[0]||null;
  const message = String(prompt || "").trim()||(file?"Explain the mathematics in this attachment.":"");
  if (!message && !files.length) return;
  let pageNumber=1;
  const pdf=file&&(file.type==="application/pdf"||/\.pdf$/i.test(file.name));
  if(pdf){const page=window.prompt("PDF page to discuss (1–100). For a full PDF use Documents.","1");if(page===null)return;pageNumber=Number(page);if(!Number.isInteger(pageNumber)||pageNumber<1||pageNumber>100){toast("Choose a page from 1 to 100.",{tone:"error"});return;}}
  if(file&&!confirm("Send this private attachment to Mimo for analysis?"))return;
  if (!canUseMimoTeacherChat(getSession())) {
    toast("Verified teacher access is needed. Refresh your session before sending.", {tone:"error"});
    return;
  }
  let payload;
  const requestId = crypto.randomUUID();
  try {
    payload = prepareFloatingAssistantRequest({
      message, messages: state.messages, requestId,
    });
    if(state.threadId)payload.threadId=state.threadId;
    payload.context=state.context||"";
  } catch (error) {
    toast(error.message, {tone:"error"});
    return;
  }
  const myGeneration = generation, myOwner = mountedUid;
  const oldDraft = input.value;
  const row = {role:"user", text:message, confirmed:false, requestId};
  const selectedMode=form.querySelector("[data-ai-mode]").value;
  state.messages.push(row);
  busy = true;
  const submit = form.querySelector('button[type="submit"]');
  const reset = root.querySelector("[data-ai=reset]");
  const progress = root.querySelector(".ai-progress");
  const label = progress.querySelector('[role="status"]');
  const stop = progress.querySelector("button");
  const stage = text => { if(label.textContent!==text)label.textContent=text; };
  progress.hidden = false;
  stage(file ? "Preparing attachment…" : "Preparing request…");
  reset.disabled = true;
  submit.disabled = true;
  if (file) { pendingFiles=[]; drawFiles(); }
  input.value = ""; // submitted message is already visible in chat
  input.dispatchEvent(new Event("input"));
  input.focus({preventScroll:true});
  form.setAttribute("aria-busy","true");
  save();
  render();
  try {
    // A single server-authorized Firebase callable, exactly as in Ask AI.
    // No automatic retry: an uncertain response may already be billable.
    const current=()=>generation===myGeneration&&mountedUid===myOwner&&!!root&&canUseMimoTeacherChat(getSession());
    let capability=selectedMode,image=null;
    if(capability==="auto"&&file&&!String(prompt||"").trim())capability=pdf?"document.discuss":"image.understand";
    if(capability==="auto"){
      const plan=await teacherChatHistory("chat.route",{message,requestId:crypto.randomUUID(),threadId:state.threadId||null,attachmentKind:file?(pdf?"pdf":"image"):null});
      if(!current())return;
      if(plan.action!=="workflow"){
        const linked=plan.action!=="read"&&state.threadId?(await teacherChatHistory("chat.get",{threadId:state.threadId})).linked:null;
        if(!current())return;
        if(plan.action==="read"&&!file){
          const target=!plan.title.trim()?{}:await findDraft(api,plan.title,linked,rows=>rows[Number(window.prompt("Choose the quiz number:\n"+rows.map((q,i)=>(i+1)+". "+q.title).join("\n")))-1]);
          if(!current())return;
          if(!target)throw Error("No quiz selected.");
          const answer=await teacherChatHistory("draft.read",{...(target.id?{quizId:target.id}:{}),...(plan.source?{source:plan.source}:{}),threadId:state.threadId,number:plan.number,message,requestId});
          if(!current())return;
          row.confirmed=true;state.threadId=answer.threadId;
          state.messages.push({role:"assistant",confirmed:true,text:answer.reply,figures:readFigures(answer.figures)});
          const link=root.querySelector("[data-ai=open-studio]");if(link)link.href="ai.html?thread="+encodeURIComponent(state.threadId);
          return;
        }
        if(file&&plan.action!=="image")throw Error("Specify the question that should receive this image.");
        const result=await editFromChat(plan,linked,file,{api,current,message,upload:uploadAsset,
          propose:(quizId,numbers,expectedVersion)=>collectProposal({quizId,numbers,message,...(expectedVersion!=null?{expectedVersion}:{}),requestId:crypto.randomUUID()},{current,request:args=>teacherChatHistory("draft.plan",args),approve:text=>window.confirm(text),progress:text=>toast(text,{tone:"info"})}),
          choose:rows=>rows[Number(window.prompt("Choose the draft number:\n"+rows.map((q,i)=>(i+1)+". "+q.title).join("\n")))-1],
          approve:text=>window.confirm(text)});
        if(!current())return;
        if(!result)throw Error("No draft changes saved.");
        const saved=await teacherChatHistory("draft.link",{threadId:state.threadId,quizId:result.id,requestId:crypto.randomUUID()});
        if(!current())return;
        state.threadId=saved.threadId||state.threadId;
        const link=root.querySelector("[data-ai=open-studio]");if(link&&state.threadId)link.href="ai.html?thread="+encodeURIComponent(state.threadId);
        row.confirmed=true;state.messages.push({role:"assistant",confirmed:true,text:result.notice+". Open the private draft to review before publishing."});
        return;
      }
      capability=plan.capability;
    }
    if(file){
      const assetId=pdf?null:await uploadAsset(file,()=>{},"image");
      if(!current())return;
      const canDirect=!pdf&&(await teacherChatHistory("chat.list",{limit:1})).directImage===true;
      if(!current())return;
      if(canDirect){image={jobId:null,assetId};capability="image.understand";}
      else {
      // Reuse the same durable extraction service as AI Studio. No second upload or automatic retry.
      const receipt=await submitMimoExtraction(file,pageNumber,{target:"chat",imageAssetId:assetId});
      if(!current())return;
      stage(pdf ? "Reading PDF page "+pageNumber+"…" : "Reading image…");
      const deadline=Date.now()+180000;
      while(current()&&Date.now()<deadline){
        const result=await readMimoExtraction(receipt.jobId);
        if(result.state==="completed"&&result.page){image={jobId:receipt.jobId,assetId};break;}
        if(["failed","attention","cancelled"].includes(result.state))break;
        await new Promise(resolve=>setTimeout(resolve,5000));
      }
      if(!current())return;
      if(!image)throw Error("Attachment job saved in Documents. Inspect it before submitting again.");
      capability=pdf?"document.discuss":"image.understand";
      }
    }
    if(!current())return;
    stage("Submitting request…");
    let response=await startTeacherWork({message,context:payload.context,threadId:state.threadId,requestId,capability,image},current);
    if(!current())return;
    if(response.threadId){
      state.threadId=response.threadId;
      root.querySelector("[data-ai=open-studio]").href="ai.html?thread="+encodeURIComponent(state.threadId);
      save();
    }
    let stopped=false, wakePoll;
    stop.disabled=false;
    stop.onclick=async()=>{
      stop.disabled=true;
      stage("Stopping…");
      try{
        const result=await teacherChatHistory("chat.cancel",{requestId});
        if(!current()||!busy||state.messages.at(-1)!==row)return;
        stopped=result.status==="cancelled";
        if(stopped)wakePoll?.();
        stage(stopped?"Stopped":"Checking final status…");
      }catch(error){
        if(!current()||!busy||state.messages.at(-1)!==row)return;
        stop.disabled=false;
        toast("Could not confirm cancellation. Check AI runs.",{tone:"error"});
      }
    };
    const until=Date.now()+180000;
    let delay=1800;
    while(current()&&["starting","running"].includes(response.status)&&Date.now()<until){
      stop.hidden=false;
      const p=response.progress;
      if(!stop.disabled)stage(p ? p.accepted+" / "+p.total+" questions ready" :
        response.status==="starting" ? "Starting…" : "Working…");
      if(!stopped)await new Promise(resolve=>{
        const timer=setTimeout(resolve,delay);
        wakePoll=()=>{clearTimeout(timer);resolve();};
      });
      wakePoll=null;
      delay=Math.min(8000,Math.round(delay*1.5));
      if(!current())return;
      if(stopped){response={status:"cancelled"};break;}
      response=await teacherChatHistory("chat.status",{requestId});
    }
    if(!current())return;
    if(response.status==="cancelled"){
      state.messages.push({role:"assistant",text:"Request stopped.",confirmed:false});
      if(!input.value&&!pendingFiles.length){
        input.value=oldDraft;
        if(file){pendingFiles=[file];drawFiles();}
      }
      return;
    }
    if(response.status!=="completed")throw Error("AI run "+response.status+". Open AI runs to inspect request "+requestId+".");
    stop.hidden=true;
    if(!response.reply){
      const saved=await teacherChatHistory("chat.get",{threadId:response.threadId});
      response={...response,reply:saved.messages?.find(m=>m.role==="assistant"&&m.requestId===requestId)?.content,saved:true};
      if(!response.reply)throw Error("Reply is saved in AI Studio. Open the conversation to view it.");
    }
    if (generation !== myGeneration || mountedUid !== myOwner || !root ||
        !canUseMimoTeacherChat(getSession())) return;
    row.confirmed = true;
    if(response.threadId){state.threadId=response.threadId;
      const link=root.querySelector("[data-ai=open-studio]");
      if(link)link.href="ai.html?thread="+encodeURIComponent(state.threadId);}
    state.messages.push({
      role:"assistant", text:response.reply+(response.progress?" Open AI Studio to review the questions.":""), confirmed:true,
      runId:response.runId || null,
    });
    if(!response.saved)state.messages.push({role:"assistant",error:true,confirmed:false,text:"Reply received, but saved history could not be confirmed."});
    // Preserve the next draft written while Mimo is working.
  } catch (error) {
    if (generation !== myGeneration || mountedUid !== myOwner || !root) return;
    const uncertain = isUncertainAssistantError(error);
    if (!input.value && !pendingFiles.length) {
      input.value = oldDraft;
      if(file){pendingFiles=[file];drawFiles();}
    }
    state.messages.push({
      role:"assistant", error:true, confirmed:false,
      text:(error?.code?mimoChatErrorMessage(error):error?.message||"Request unavailable.") +
        (uncertain ? "\nRequest reference: " + requestId : ""),
    });
  } finally {
    if (generation === myGeneration && mountedUid === myOwner && root) {
      busy = false;
      progress.hidden = true;
      stop.hidden=true;
      stop.onclick=null;
      reset.disabled=false;
      submit.disabled = false;
      input.readOnly = false;
      form.removeAttribute("aria-busy");
      save();
      render();
      input.dispatchEvent(new Event("input"));
    }
  }
}

function render() {
  const welcome = `<div class="ai-msg assistant"><p>Ask a question, check a solution or edit a quiz draft.</p><p class="ai-limitation">Use Auto for draft edits. Attach an image or one PDF page, or snip math from this page.</p><div class="ai-suggest"><button type="button" data-ai="how">How chat works</button></div></div>`;
  // The transcript only grows until the conversation is replaced. Keep
  // existing SVGs, expanded sources and resolved diagrams intact on replies.
  const messages=state.messages;
  if(log.conversation!==messages || !messages.length){
    clearMath(log);
    log.innerHTML=messages.length?"":welcome;
    log.conversation=messages;
    log.renderedCount=0;
  }
  if(!messages.length)return;
  if(!log.renderedCount)log.replaceChildren();
  for(let i=log.renderedCount;i<messages.length;i++){
    const message=messages[i],user=message.role==="user";
    const bubble=document.createElement("div");
    bubble.className=user?"ai-msg user":"ai-msg assistant"+(message.error?" error":"");
    bubble.innerHTML=`<div class="ai-rich" data-ai-rich="${i}"></div><button type="button" class="ai-copy-msg" data-ai="copy-msg" data-i="${i}" aria-label="${user?"Copy your message":"Copy assistant message"}">Copy</button>`;
    const node=bubble.firstElementChild;
    if(!user)renderChatMarkdown(node, message.text);
    else if(/\$|\\(?:\(|\[|begin\{)/.test(message.text))
      renderChatMarkdown(node,message.text,{quizPreviewEnabled:false});
    else node.textContent=message.text;
    log.append(bubble);
    if(message.figures)appendQuizFigures(node,message.figures);
    if(node.querySelector(".qa-math"))void typesetChatMarkdown(node,typeset).then(()=>{
      if(node.isConnected&&log.lastElementChild===bubble)log.scrollTop=log.scrollHeight;
    });
  }
  log.renderedCount=messages.length;
  log.scrollTop=log.scrollHeight;
}

async function onLogClick(event) {
  const copy = event.target.closest("[data-ai=copy-msg]");
  if (copy) {
    const index=Number(copy.dataset.i);
    const message=Number.isInteger(index)?state.messages[index]:null;
    if (!message) return;
    try {
      await navigator.clipboard.writeText(message.text);
      copy.textContent="Copied";
    } catch {
      toast("Copy unavailable. Select the message text to copy it.",{tone:"info"});
    }
    return;
  }
  if (event.target.closest("[data-ai=how]")) {
    state.messages.push({
      role:"assistant", confirmed:false,
      text:"Try “Give me a hint” or “Find the Algebra quiz and change question 3”. Auto picks the workflow. Review draft changes before saving. Use the open button to continue in AI Studio, or AI runs to check a pending request.",
    });
    save();
    render();
  }
}

const SIZE_KEY = "mathquiz.assistantSize";
function initResize(panel) {
  const limits = () => ({
    minW: 320,
    minH: 360,
    maxW: innerWidth - 32,
    maxH: innerHeight - 92,
  });
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const apply = (w, h) => {
    const l = limits();
    if (w != null) panel.style.setProperty("--ai-w", clamp(w, l.minW, l.maxW) + "px");
    if (h != null) panel.style.setProperty("--ai-h", clamp(h, l.minH, l.maxH) + "px");
  };
  const saveSize = () => {
    const r = panel.getBoundingClientRect();
    try {
      localStorage.setItem(SIZE_KEY, JSON.stringify({ w: Math.round(r.width), h: Math.round(r.height) }));
    } catch {}
  };
  try {
    const s = JSON.parse(localStorage.getItem(SIZE_KEY) || "null");
    if (s) apply(s.w, s.h);
  } catch {}
  const reset = () => {
    panel.style.removeProperty("--ai-w");
    panel.style.removeProperty("--ai-h");
    try {
      localStorage.removeItem(SIZE_KEY);
    } catch {}
  };
  panel.querySelectorAll("[data-grip]").forEach((grip) => {
    const mode = grip.dataset.grip;
    grip.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      grip.setPointerCapture(ev.pointerId);
      const start = panel.getBoundingClientRect(),
        x0 = ev.clientX,
        y0 = ev.clientY;
      const move = (m) =>
        apply(mode.includes("w") ? start.width + (x0 - m.clientX) : null, mode.includes("n") ? start.height + (y0 - m.clientY) : null);
      const up = () => {
        grip.removeEventListener("pointermove", move);
        grip.removeEventListener("pointerup", up);
        grip.removeEventListener("pointercancel", up);
        saveSize();
      };
      grip.addEventListener("pointermove", move);
      grip.addEventListener("pointerup", up);
      grip.addEventListener("pointercancel", up);
    });
    grip.addEventListener("dblclick", reset);
    grip.addEventListener("keydown", (ev) => {
      const step = ev.shiftKey ? 80 : 24,
        r = panel.getBoundingClientRect(),
        dir = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[ev.key];
      if (!dir || (mode === "w" && !dir[0]) || (mode === "n" && !dir[1])) return;
      ev.preventDefault();
      apply(dir[0] ? r.width + dir[0] : null, dir[1] ? r.height + dir[1] : null);
      saveSize();
    });
  });
  addEventListener("resize", () => {
    const r = panel.getBoundingClientRect();
    if (panel.style.getPropertyValue("--ai-w") || panel.style.getPropertyValue("--ai-h")) apply(r.width, r.height);
  });
}

const DOCK_KEY = "mathquiz.assistantDock";
// Move the whole floating toolbar by its handle, not by accidentally
// dragging an action button. There are no API calls in this interaction.
function initDockDrag(dock) {
  const handle = dock.querySelector(".ai-dock-handle");
  let dragging = null;
  const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
  function place(x, y) {
    const rect = dock.getBoundingClientRect();
    x = clamp(x, 4, Math.max(4, innerWidth - rect.width - 4));
    y = clamp(y, 4, Math.max(4, innerHeight - rect.height - 4));
    Object.assign(dock.style, {
      left: x + "px", top: y + "px", right: "auto", bottom: "auto",
    });
    return { x, y };
  }
  function persist() {
    const rect = dock.getBoundingClientRect();
    try {
      localStorage.setItem(DOCK_KEY,
        JSON.stringify({ x: Math.round(rect.left), y: Math.round(rect.top) }));
    } catch {}
  }
  function reset() {
    for (const prop of ["left", "top", "right", "bottom"])
      dock.style.removeProperty(prop);
    try { localStorage.removeItem(DOCK_KEY); } catch {}
  }
  try {
    const saved = JSON.parse(localStorage.getItem(DOCK_KEY) || "null");
    if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y))
      place(saved.x, saved.y);
  } catch {}
  const down = (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const rect = dock.getBoundingClientRect();
    dragging = { id: event.pointerId, dx: event.clientX - rect.left,
      dy: event.clientY - rect.top };
    handle.setPointerCapture?.(event.pointerId);
  };
  const move = (event) => {
    if (!dragging || event.pointerId !== dragging.id) return;
    place(event.clientX - dragging.dx, event.clientY - dragging.dy);
  };
  const up = (event) => {
    if (!dragging || event.pointerId !== dragging.id) return;
    dragging = null;
    persist();
  };
  const keys = (event) => {
    const movements = {
      ArrowUp: [0, -1], ArrowDown: [0, 1],
      ArrowLeft: [-1, 0], ArrowRight: [1, 0],
    };
    const direction = movements[event.key];
    if (!direction) return;
    event.preventDefault();
    const rect = dock.getBoundingClientRect();
    const step = event.shiftKey ? 60 : 20;
    place(rect.left + direction[0] * step, rect.top + direction[1] * step);
    persist();
  };
  const fit = () => {
    if (!dock.style.left) return;
    const rect = dock.getBoundingClientRect();
    place(rect.left, rect.top);
  };
  handle.addEventListener("pointerdown", down);
  handle.addEventListener("pointermove", move);
  handle.addEventListener("pointerup", up);
  handle.addEventListener("pointercancel", up);
  handle.addEventListener("keydown", keys);
  handle.addEventListener("dblclick", reset);
  window.addEventListener("resize", fit);
  return () => {
    window.removeEventListener("resize", fit);
    handle.removeEventListener("pointerdown", down);
    handle.removeEventListener("pointermove", move);
    handle.removeEventListener("pointerup", up);
    handle.removeEventListener("pointercancel", up);
    handle.removeEventListener("keydown", keys);
    handle.removeEventListener("dblclick", reset);
  };
}
