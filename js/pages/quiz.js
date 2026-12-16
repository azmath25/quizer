import {mountHandwriting,handwritingHTML} from "../components/handwriting.js";
import {quizCache,cacheHints,storeQuestion,restoreQuestion,peekQuizImages,loadQuizImages} from "../services/quiz-cache.js";
import { scrollBehavior } from "../core/device.js";
import { go, onLeave, onLeaveGuard } from "../core/router.js";
import { api } from "../services/api.js";
import {saveBeforeNavigate}
  from "../services/runner-scheduling.js";
import {
  loadStars,
  isStarred,
  toggleStar,
  itemRef,
} from "../services/stars.js";

import { resolveAsset } from "../core.js";
import {
  saveRecovery,
  loadRecovery,
  clearRecovery,
} from "../services/recovery.js";
import { getSession } from "../firebase-client.js";
import {
  e,
  points,
  action,
  busy,
  message,
  dialog,
  confirmDialog,
} from "../components/ui.js";
import { typeset, clearMath } from "../components/math-content.js";
import { loginURL } from "../core/navigation.js";
import { showQuizRules } from "./quiz-rules.js";
export async function mount(root, session, ui) {
  const params = new URLSearchParams(location.search),
    attemptId = params.get("attempt"),
    quizId = params.get("id"),
    retrySource = params.get("retry");
  if (attemptId) {
    if (!session.user) {
      go(loginURL(), { replace: true });
      return;
    }
    // Start the local read alongside authorization. No cached content can
    // reach the runner until getAttempt confirms access and pins the revision.
    const localRead = quizCache(attemptId).catch(()=>null);
    const attempt = await api("getAttempt", { attemptId });
    if (attempt.status === "active" && attempt.settings.allowBack) {
      // Give a nearly finished storage read a short head start over another
      // network round trip. Blocked storage must never hold up the quiz.
      let timer;
      try {
        await Promise.race([localRead, new Promise(resolve=>{timer=setTimeout(resolve,80);})]);
      } finally { clearTimeout(timer); }
    }
    if (!root.isConnected || getSession().epoch !== session.epoch) return;
    return runner(root, attempt, session, ui);
  }
  if (!quizId) {
    ui.empty();
    return;
  }
  const q = await api("getQuizOverview", { quizId });
  const labels = {
    AUTH_REQUIRED: "Sign in to start",
    EMAIL_UNVERIFIED: "Verify your email first",
    ACCOUNT_DISABLED: "Account disabled",
    ACCESS_PENDING: "Awaiting teacher approval",
    ACCESS_DECLINED: "Your request was declined",
    ACCESS_REVOKED: "Access has been revoked",
    QUIZ_NOT_OPEN: "This quiz has not opened yet",
    QUIZ_CLOSED: "This quiz has closed",
    ATTEMPT_LIMIT: "No attempts remaining",
    ROLE_REQUIRED: "Teacher approval required",
    RESOURCE_UNAVAILABLE: "This quiz is not available for new attempts",
  };
  if(!root.isConnected || getSession().epoch!==session.epoch)return;
  ui.overview({q,quizId,signedIn:!!session.user,retry:!!retrySource,reason:labels[q.reason]});
  action(root, "#start", () => {
    showQuizRules(root, retrySource ? {...q, retrySourceAttemptId: retrySource} : q, {
      begin: () => api("startAttempt", {
        quizId,
        ...(retrySource ? { sourceAttemptId: retrySource } : {}),
      }),
      started: async (attempt) => {
        history.replaceState(null, "", `quiz.html?attempt=${encodeURIComponent(attempt.attemptId)}`);
        await runner(root, attempt, session, ui);
      },
    });
  });
  action(root, "#request-access", async () => {
    const values = await dialog({
      title: "Request quiz access",
      body: '<label class="field"><span>Message to the teacher (optional)</span><textarea name="message" maxlength="500" rows="3"></textarea></label>',
      confirm: "Send request",
    });
    if (!values) return;
    await api("requestQuizAccess", { quizId, message: values.get("message") });
    location.reload();
  });
}
async function runner(root, initial, session, ui) {
  let a = initial;
  if (a.status !== "active") {
    go(`results.html?id=${a.attemptId}`, { replace: true });
    return;
  }
  const attemptId = a.attemptId,
    uid = session.user.uid,
    epoch = getSession().epoch;
  let viewSequence = 0,
    navigating = false;
  let index = a.settings.allowBack ? a.uiState.currentIndex : a.currentFrontier,
    answers = new Map(),
    pending = new Map(),
    saving = null,
    inflight = null,
    debounce,
    timer,
    stopped = false,
    conflict = false,
    lastSend = 0;
  const flagged = new Set(a.uiState.flaggedItemIds);
  const cursorKey="mathquiz.recovery.cursor."+uid+"."+attemptId;
  if(a.settings.allowBack)try{const cursor=JSON.parse(sessionStorage.getItem(cursorKey)||"null");if(cursor?.revision===a.quizRevisionId&&Number.isInteger(cursor.index)&&cursor.index>=0&&cursor.index<a.order.length)index=cursor.index;}catch{}
  function rememberCursor(){if(a.settings.allowBack)try{sessionStorage.setItem(cursorKey,JSON.stringify({revision:a.quizRevisionId,index}));}catch{}}
  function clearCursor(){try{sessionStorage.removeItem(cursorKey);}catch{}}
  let flagChain = Promise.resolve(),uiTimer=null,uiDirty=false;
  let serverBase = Date.parse(a._serverTime),
    basePerf = performance.now(),
    lastWarning = 0;
  root.querySelector(".quiz-rules")?.remove();
  ui.runner(a);
  const question = root.querySelector("#question-panel"),
    saveStatus = root.querySelector("#save-status");
  // The fixed bottom navigation varies in height with safe-area, zoom and
  // device text size. Measure its actual top edge instead of assuming 72px.
  const mobileNav = document.querySelector("#mobile-nav");
  const syncMobileClearance = () => {
    if (!mobileNav) return;
    const rect = mobileNav.getBoundingClientRect();
    if (rect.height < 1) {
      root.style.removeProperty("--runner-mobile-nav-clearance");
      return;
    }
    root.style.setProperty(
      "--runner-mobile-nav-clearance",
      `${Math.ceil(Math.max(0, window.innerHeight - rect.top) + 8)}px`,
    );
  };
  const mobileNavObserver = typeof ResizeObserver === "function" && mobileNav
    ? new ResizeObserver(syncMobileClearance) : null;
  mobileNavObserver?.observe(mobileNav);
  window.addEventListener("resize", syncMobileClearance);
  window.visualViewport?.addEventListener("resize", syncMobileClearance);
  syncMobileClearance();
  function saveLabel(text, failed = false) {
    if (saveStatus.textContent !== text) saveStatus.textContent = text;
    saveStatus.classList.toggle("danger-text", failed);
    root.querySelector("#save-actions").hidden = !failed;
    root.querySelector("#retry-save").hidden = !failed || conflict;
    root.querySelector("#resolve-conflict").hidden = !failed || !conflict;
  }
  function clock() {
    serverBase = Date.parse(a._serverTime);
    basePerf = performance.now();
  }
  function remember() {
    try {if (pending.size)
      saveRecovery(uid, attemptId, {
        answerVersion: a.answerVersion,
        changes: [...pending].map(([itemId, p]) => ({ itemId, ...p })),
      });
    else clearRecovery(uid, attemptId);
    }catch{/* Storage quota or private browsing must not prevent server saves. */}
  }
  function grid() {
    root.querySelector("#answered-count").textContent =
      `${a.answeredCount} of ${a.order.length} saved answers`;
    const position = root.querySelector("#mobile-question-position");
    if (position) {
      position.textContent = `Problem ${index + 1} of ${a.order.length}`;
      position.setAttribute("aria-label", `Problem ${index + 1} of ${a.order.length}. Open problem navigator`);
    }
    const gridNode = root.querySelector("#question-grid");
    ui.grid(gridNode,root.querySelector("#flag-list"),a,index,flagged,itemId=>
      pending.has(itemId) ? !!pending.get(itemId).value.trim()
        : !!(answers.get(itemId)?.value?.trim() || a.answeredItemIds?.includes(itemId)));
    root
      .querySelectorAll("[data-index]")
      .forEach(
        (b) =>
          (b.onclick = () =>
            busy(b, () => navigate(Number(b.dataset.index)), root)),
      );
    root
      .querySelector("#quiz-progress")
      .style.setProperty(
        "--progress",
        `${((index + 1) / a.order.length) * 100}%`,
      );
    root.querySelector("#previous").disabled =
      !a.settings.allowBack || index === 0;
    root.querySelector("#next").textContent =
      index === a.order.length - 1 ? "Review & submit" : "Next problem";
  }
  const local=await quizCache(attemptId,a.quizRevisionId,{immediate:true,hydrate:a.settings.allowBack});
  if(stopped||getSession().epoch!==epoch||!root.isConnected){mobileNavObserver?.disconnect();window.removeEventListener("resize",syncMobileClearance);window.visualViewport?.removeEventListener("resize",syncMobileClearance);return;}
  local.persistImages=a.settings.allowBack;
  const itemCache = new Map(),
    ready = new Set();
  function seedItem(item) {
    if(a.settings.allowBack)storeQuestion(local,item);
    itemCache.set(item.itemId, Promise.resolve(item));
    ready.add(item.itemId);
  }
  // The newly committed start response may include its first student-safe
  // question. Reuse it instead of making a second authorized Storage read.
  // Older backend revisions simply fall back to getAttemptQuestions.
  if (a.firstQuestion?.itemId === a.order[index])
    seedItem(a.firstQuestion);
  if(a.settings.allowBack && Array.isArray(a.initialQuestions)){
    const allowed=new Set(a.order);
    for(const item of a.initialQuestions.slice(0,99))
      if(item && allowed.has(item.itemId) && !itemCache.has(item.itemId))seedItem(item);
  }
  function fetchItem(itemId) {
    if (!itemCache.has(itemId)) {
      // A missing foreground item gets priority. Reserve its immediate
      // successor in the same call instead of making a second lookahead RPC.
      const pos = a.order.indexOf(itemId);
      const next = a.settings.allowBack && pos >= 0 ? a.order[pos + 1] : null;
      fetchBatch([itemId, ...(next && !itemCache.has(next) ? [next] : [])]);
    }
    return itemCache.get(itemId);
  }
  const ctx = { kind: "attempt", id: attemptId };
  const pendingImageURL = "data:image/svg+xml," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="160" viewBox="0 0 600 160"><rect width="600" height="160" rx="12" fill="#e6eff5"/><text x="300" y="85" font-family="sans-serif" text-anchor="middle" font-size="22" fill="#33516a">Loading diagram…</text></svg>'
  );
  // Signed links are fetched only as needed. Browser image loading must never
  // delay the question statement, timer, or ability to save an answer.
  function fillQuestionImages(bindings, version) {
    if (!Object.keys(bindings).length) return;
    const apply = async () => {
      const urls = await loadQuizImages(local,bindings,ctx,{foreground:true,onImage:(alias,url)=>{
        if(stopped||version!==viewSequence||getSession().epoch!==epoch)return;
        for(const img of question.querySelectorAll("img[data-quiz-image-pending]")){
          if(!resolveAsset({[alias]:url},img.alt))continue;
          img.src=url;img.removeAttribute("data-quiz-image-pending");
        }
      }});
      if (stopped || version !== viewSequence || getSession().epoch !== epoch)
        return;
      const imgs = question.querySelectorAll("img[data-quiz-image-pending]");
      for (const img of imgs) {
        const url = resolveAsset(urls, img.alt);
        if (url) {
          img.src = url;
          img.removeAttribute("data-quiz-image-pending");
        } else {
          img.title = "Diagram unavailable.";
        }
      }
    };
    apply().catch((error) => {
      if (stopped || version !== viewSequence) return;
      for (const img of question.querySelectorAll("img[data-quiz-image-pending]"))
        img.title = "Diagram could not be loaded.";
      if (!question.querySelector("#retry-diagrams")) {
        const button = document.createElement("button");
        button.id = "retry-diagrams";
        button.className = "button secondary small";
        button.type = "button";
        button.textContent = "Retry diagrams";
        button.onclick = () => {
          button.remove();feedback.remove();
          fillQuestionImages(bindings, version);
        };
        const feedback = document.createElement("p");
        feedback.className = "quiz-image-feedback";
        feedback.textContent = error?.message || "Diagram loading failed.";
        question.append(feedback, button);
      }
    });
  }
  function fetchBatch(ids) {
    ids = [...new Set(ids)].filter(id => !itemCache.has(id));
    if (!ids.length) return;
    // Only a fresh version-zero attempt guarantees that every answer
    // revision is zero. Later versions include answers that were cleared.
    // Recheck each batch because IndexedDB may finish after the first RPC.
    if (a.settings.allowBack === true && a.quizRevisionId &&
        local.revision === a.quizRevisionId && a.answerVersion === 0 &&
        a.answeredCount === 0 && a.answeredItemIds?.length === 0) {
      ids = ids.filter(id=>{
        const content = local.items.get(id);
        if (!content || content.itemId !== id || typeof content.statementLatex !== "string" ||
            !Array.isArray(content.options)) return true;
        itemCache.set(id, Promise.resolve({...content, answer:{value:"",revision:0,updatedAt:null}}));
        ready.add(id);
        return false;
      });
      if (!ids.length) return;
    }
    const hints=a.settings.allowBack?cacheHints(local,ids):{};
    const batch=api("getAttemptQuestions",{attemptId,itemIds:ids,...hints}).catch(error=>{
      if(!hints.cachedRevisionId||!/invalid.argument/i.test(error.code||""))throw error;
      return api("getAttemptQuestions",{attemptId,itemIds:ids});
    });
    batch.catch(() => {});
    for (const id of ids) {
      const p = batch.then((r) => {
        const item = r.items.find((i) => i.itemId === id);
        if (!item) throw new Error("Problem not returned.");
        if (stopped || getSession().epoch !== epoch)
          throw new Error("Quiz session changed.");
        const full=restoreQuestion(local,item);
        if(a.settings.allowBack&&!item.contentCached)storeQuestion(local,full);
        ready.add(id);
        return full;
      });
      p.catch(() => {
        if (itemCache.get(id) === p) itemCache.delete(id);
      });
      itemCache.set(id, p);
    }
  }
  // Prioritize the immediate upcoming problems, then warm the remaining
  // authorized content in bounded batches while the student works.
  let warming=false;
  const warmed=new Set();
  async function warmNearby(){
    if(warming||!a.settings.allowBack||stopped)return;
    warming=true;
    try{
      const ordered=[...a.order.slice(index+1),...a.order.slice(0,index+1)].slice(0,100).filter(id=>!warmed.has(id));
      for(let i=0;i<ordered.length;i+=5){
        if(stopped||getSession().epoch!==epoch)return;
        const ids=ordered.slice(i,i+5);
        // The text API accepts 20 items. Advancing that window with every
        // 5-image group produced a separate RPC for each five new items.
        // Start at most two disjoint text batches per wave. Images still
        // advance five at a time and foreground reads reuse these promises.
        if(i%40===0){
          fetchBatch(ordered.slice(i,i+20));
          if(i+20<ordered.length)fetchBatch(ordered.slice(i+20,i+40));
        }
        const items=await Promise.allSettled(ids.map(fetchItem));
        const bindings={};
        for(const entry of items)if(entry.status==="fulfilled")
          for(const assetId of Object.values(entry.value.questionAssetBindings||{}))bindings[assetId]=assetId;
        try{const urls=await loadQuizImages(local,bindings,ctx);items.forEach((entry,j)=>{if(entry.status==="fulfilled"&&Object.values(entry.value.questionAssetBindings||{}).every(id=>urls[id]))warmed.add(ids[j]);});}catch{}
      }
    }finally{warming=false;}
  }
  async function showQuestion() {
    if (stopped) return;
    const view = ++viewSequence;
    const started=performance.now();
    let diagnostic=false;try{diagnostic=sessionStorage.getItem('quizer:perf')==='1';}catch{}
    const itemId = a.order[index];
    const cacheReady=ready.has(itemId);
    if (!ready.has(itemId)) ui.waiting(question);
    const item = await fetchItem(itemId);
    const fetched=performance.now();
    if (stopped || view !== viewSequence || getSession().epoch !== epoch) return;
    if (!pending.has(itemId) && !answers.has(itemId))
      answers.set(itemId, item.answer);
    const current =
      pending.get(itemId)?.value ?? answers.get(itemId)?.value ?? "";
    // Render text and interactive answers immediately. Placeholder images are
    // replaced in place once signed URLs arrive, without rebuilding inputs.
    const bindings = item.questionAssetBindings || {};
    const images = {...Object.fromEntries(Object.keys(bindings).map(alias=>[alias,pendingImageURL])),...peekQuizImages(local,bindings)};
    // On unshuffled attempts the server can omit 499 redundant option-order
    // arrays and avoid loading every question during start. Preserve exactly
    // the original pinned option order; shuffled attempts still honor their
    // server-generated per-item permutation.
    const optionIds = a.optionOrder?.[itemId] ??
      (item.options ?? []).map((choice) => choice.id);
    const options = optionIds.map((id) =>
      item.options.find((o) => o.id === id),
    );
    if (view !== viewSequence || stopped) return;
    clearMath(question);
    ui.question(question,view,{item,current,index,count:a.order.length,images,options,
      star:isStarred(itemRef(a.quizId,itemId)),flag:flagged.has(itemId)});
    for (const img of question.querySelectorAll("img")) {
      img.loading="eager";
      if (img.getAttribute("src") === pendingImageURL)
        img.dataset.quizImagePending = "true";
    }
    fillQuestionImages(bindings, view);
    // Start foreground images before background prefetch so they get priority.
    void warmNearby().catch(()=>{});
    function change(value) {
      const base = answers.get(itemId) ?? { revision: 0, value: "" };
      const wasAnswered=Boolean((pending.get(itemId)?.value ?? base.value).trim());
      if (
        value === base.value &&
        !inflight?.payload.changes.some((c) => c.itemId === itemId)
      )
        pending.delete(itemId);
      else pending.set(itemId, { value, expectedRevision: base.revision });
      remember();
      saveLabel(pending.size ? "Unsaved changes…" : "All changes saved");
      // Rebuild the navigator only when the answered/unanswered state changes.
      if (Boolean(value.trim()) !== wasAnswered) grid();
      clearTimeout(debounce);
      debounce = setTimeout(
        () => flush().catch(() => {}),
        Math.max(800, 1000 - (Date.now() - lastSend)),
      );
    }
    question
      .querySelectorAll("[name=answer]")
      .forEach((n) => (n.onchange = () => change(n.value)));
    question.querySelector("#clear-answer")?.addEventListener("click", () => {
      question
        .querySelectorAll("[name=answer]")
        .forEach((n) => (n.checked = false));
      change("");
    });
    const input = question.querySelector("#answer-text");
    if (input) {
      input.oninput=()=>change(input.value);
      input.onblur=()=>flush().catch(()=>{});
      mountHandwriting(input,{value:current,manual:true,onChange:change,onSave:flush,attemptId,itemId,uid});
    }
    const flagBtn = question.querySelector("#flag");
    flagBtn.onclick = () => {
      const on = !flagged.has(itemId);
      on ? flagged.add(itemId) : flagged.delete(itemId);
      flagBtn.setAttribute("aria-pressed", String(on));
      flagBtn.setAttribute("aria-label", on ? "Remove flag from problem" : "Flag problem");
      grid();
      queueFlags();
    };
    const starBtn = question.querySelector("#star");
    starBtn.onclick = () =>
      toggleStar({
        kind: "quizItem",
        attemptId,
        quizId: a.quizId,
        itemId,
        title: `Problem ${index + 1} · ${a.quizTitle}`,
      }).catch((error) =>
        saveLabel(error.message || "Could not update star.", true),
      );
    // Navigation controls must reflect the new question immediately, not
    // after the MathJax queue completes.
    grid();
    const rendered=performance.now();
    await typeset(question);
    if (stopped || view !== viewSequence || getSession().epoch !== epoch) return;
    if(diagnostic)console.debug('[Quizer timing] questionRender',{
      questionCount:a.order.length,position:index+1,cacheReady,
      fetchMs:Math.round(fetched-started),domMs:Math.round(rendered-fetched),
      mathMs:Math.round(performance.now()-rendered),totalMs:Math.round(performance.now()-started),
    });
    if (!pending.size)
      saveLabel(
        a.lastSavedAt
          ? "Saved " + new Date(a.lastSavedAt).toLocaleTimeString()
          : "Ready",
      );
  }
  async function flush() {
    clearTimeout(debounce);
    if (stopped || getSession().epoch !== epoch) return;
    if (saving) {
      await saving;
      if (pending.size) return flush();
      return;
    }
    if (!pending.size && !inflight) return;
    if (conflict)
      throw new Error("Review the conflicting response before continuing.");
    saving = (async () => {
      if (!inflight)
        inflight = {
          requestId: crypto.randomUUID(),
          payload: {
            attemptId,
            expectedAnswerVersion: a.answerVersion,
            changes: [...pending]
              .slice(0, 20)
              .map(([itemId, change]) => ({ itemId, ...change })),
          },
        };
      saveLabel("Saving…");
      lastSend = Date.now();
      try {
        const result = await api(
          "saveAnswers",
          inflight.payload,
          inflight.requestId,
        );
        for (const confirmed of result.confirmed) {
          const sent = inflight.payload.changes.find(
            (c) => c.itemId === confirmed.itemId,
          );
          answers.set(confirmed.itemId, {
            value: sent.value,
            revision: confirmed.revision,
            updatedAt: confirmed.savedAt,
          });
          const next = pending.get(confirmed.itemId);
          if (next?.value === sent.value) pending.delete(confirmed.itemId);
          else if (next)
            pending.set(confirmed.itemId, {
              ...next,
              expectedRevision: confirmed.revision,
            });
        }
        a.answerVersion = result.answerVersion;
        a.answeredCount = result.answeredCount;
        a.answeredItemIds = result.answeredItemIds;
        a.lastSavedAt = result.savedAt;
        inflight = null;
        remember();
        saveLabel(pending.size ? "New changes waiting…" : "All changes saved");
        grid();
      } catch (error) {
        const reason = error.details?.reason ?? error.reason;
        if (reason === "VERSION_CONFLICT") {
          conflict = true;
          root.querySelector("#resolve-conflict").hidden = false;
          saveLabel(
            "Another tab changed your answers. Review the conflict.",
            true,
          );
        } else if (["ATTEMPT_EXPIRED", "ATTEMPT_FROZEN"].includes(reason)) {
          saveLabel("Time ended. Only confirmed answers will be marked.", true);
          await checkExpiry();
        } else saveLabel("Not saved. Check your connection and retry.", true);
        throw error;
      }
    })();
    try {
      await saving;
    } finally {
      saving = null;
    }
    if (pending.size) return flush();
  }
  function sendUiState(){
    clearTimeout(uiTimer);uiTimer=null;
    if(!uiDirty||getSession().epoch!==epoch)return flagChain;
    uiDirty=false;
    const payload={attemptId,flags:[...flagged],...(a.settings.allowBack?{index}:{})};
    const task=flagChain.catch(()=>{}).then(()=>api("saveAttemptUiState",payload)).catch(error=>{
      if(!stopped&&getSession().epoch===epoch){
        uiDirty=true;
        saveLabel(error.message||"Could not save position or flags.",true);
      }
      throw error;
    });
    flagChain=task.then(state=>{if(state&&!stopped)a.uiState={...a.uiState,version:state.version};});
    flagChain.catch(()=>{});
    return flagChain;
  }
  function queueFlags(){
    uiDirty=true;clearTimeout(uiTimer);
    if(a.settings.allowBack)uiTimer=setTimeout(()=>void sendUiState().catch(()=>{}),750);
    else void sendUiState().catch(()=>{});
  }
  document.addEventListener("stars-changed", syncStar);
  function syncStar() {
    const b = question.querySelector("#star");
    if (!b || !a.order[index]) return;
    const on = isStarred(itemRef(a.quizId, a.order[index]));
    b.setAttribute("aria-pressed", String(on));
    b.setAttribute("aria-label", on ? "Remove star from problem" : "Star problem");
  }
  loadStars().catch(() => {});
  let syncChain = Promise.resolve();
  function syncNavigation(target) {
    const run = async () => {
      // Never permit server navigation to overtake an answer save.
      await flagChain.catch(()=>{});
      const state = await saveBeforeNavigate(
        flush, () => api("navigateAttempt", { attemptId, targetIndex: target }),
      );
      a.currentFrontier = state.currentFrontier;
      a.uiState = { ...state.uiState, flaggedItemIds: [...flagged] };
      if (state.item) seedItem(state.item);
    };
    const result = syncChain.catch(() => {}).then(run);
    syncChain = result;
    return result;
  }
  async function navigate(target) {
    if(target===index||navigating||target<0||target>=a.order.length||stopped)return;
    if(a.settings.allowBack){
      question.querySelector("canvas")?.dispatchEvent(new Event("quizer-finish-ink"));
      index=target;rememberCursor();queueFlags();
      if(pending.size)void flush().catch(()=>{});
      void showQuestion().catch(error=>{if(!stopped&&index===target){ui.failure(question,error.message||"Could not load problem.",false);question.querySelector("#retry-local-question").onclick=()=>void showQuestion().catch(err=>saveLabel(err.message,true));}});
      question.scrollIntoView({block:"start",behavior:scrollBehavior()});
      return;
    }
    navigating = true;
    try {
      const sync = syncNavigation(target);
      if (ready.has(a.order[target])) {
        // Problem already loaded: show it now and let the server catch up.
        const previous = index;
        index = target;
        showQuestion().catch(() => {});
        sync.catch((error) => {
          if (index !== target) return;
          index = previous;
          showQuestion().catch(() => {});
          saveLabel(error.message || "Could not change problem.", true);
        });
      } else {
        await sync;
        index = target;
        await showQuestion();
      }
      question.scrollIntoView({ block: "start", behavior: scrollBehavior() });
    } finally {
      navigating = false;
    }
  }
  async function submit() {
    question.querySelector("canvas")?.dispatchEvent(new Event("quizer-finish-ink"));
    await syncChain.catch(()=>{});
    await flush();
    const remaining = a.order.length - a.answeredCount;
    const yes = await dialog({
      title: "Submit your quiz?",
      body: `<p>${a.answeredCount} answered · ${remaining} unanswered.</p><p>After submission, you cannot change your answers.</p>`,
      confirm: "Submit quiz",
    });
    if (!yes) return;
    await syncChain.catch(()=>{});
    await flush();
    await sendUiState().catch(()=>{});
    const result = await api("submitAttempt", { attemptId });
    clearCursor();
    stopped = true;
    clearInterval(timer);
    clearRecovery(uid, attemptId);
    window.removeEventListener("beforeunload", unload);
    go(`results.html?id=${attemptId}`, { replace: true });
  }
  let checking = false;
  async function checkExpiry() {
    if (checking || stopped) return;
    checking = true;
    try {
      a = await api("getAttempt", { attemptId });
      clock();
      if (a.status !== "active") {
        stopped = true;
        clearInterval(timer);
        pending.clear();
        inflight = null;
        clearRecovery(uid, attemptId);clearCursor();
        window.removeEventListener("beforeunload", unload);
        go(`results.html?id=${attemptId}`, { replace: true });
      }
    } finally {
      checking = false;
    }
  }
  function tick() {
    if (stopped) return;
    const seconds = a.deadlineAt
      ? Math.max(
          0,
          Math.ceil(
            (Date.parse(a.deadlineAt) -
              (serverBase + performance.now() - basePerf)) /
              1000,
          ),
        )
      : null;
    const label = seconds === null
      ? "Untimed"
      : `${Math.floor(seconds / 60)
          .toString().padStart(2, "0")}:${(seconds % 60)
          .toString().padStart(2, "0")}`;
    // Both visible placements use the same server-based clock. The mobile
    // bar stays under the fixed header; the desktop clock stays in the rail.
    for (const timerNode of root.querySelectorAll("#timer, #timer-mobile")) {
      timerNode.querySelector("span").textContent = label;
      timerNode.classList.toggle("urgent", seconds !== null && seconds <= 60);
      timerNode.classList.toggle("warn",
        seconds !== null && seconds > 60 && seconds <= 300);
    }
    if (seconds !== null && seconds <= 60 && lastWarning !== 1) {
      root.querySelector("#timer-announcement").textContent =
        "Less than one minute remains.";
      lastWarning = 1;
    }
    if (seconds === 0)
      checkExpiry().catch(() =>
        saveLabel("Reconnecting to confirm the deadline…", true),
      );
  }
  const unload = (event) => {
    if (!stopped) {
      event.preventDefault();
      event.returnValue = "";
    }
  };
  const visibility = () => {
    if (document.hidden) {question.querySelector("canvas")?.dispatchEvent(new Event("quizer-finish-ink"));flush().catch(()=>{});void sendUiState().catch(()=>{});}
    else checkExpiry().catch(() => {});
  };
  const sessionCleared = () => {
    stopped = true;
    clearInterval(timer);
    clearTimeout(debounce);
    clearTimeout(uiTimer);pending.clear();
  };
  window.addEventListener("beforeunload", unload);
  document.addEventListener("visibilitychange", visibility);
  document.addEventListener("session-cleared", sessionCleared, { once: true });
  onLeaveGuard(() => !stopped ? "Leave this active quiz? Saved answers are retained, but the timer continues. Unsaved answers may be lost." : false);
  const press = (sel) => {
    const b = root.querySelector(sel);
    if (b && !b.disabled) b.click();
  };
  const keys = (event) => {
    if (stopped || event.metaKey || event.ctrlKey || event.altKey) return;
    if (document.querySelector("dialog[open]")) return;
    // Let form fields, radio groups, links and buttons keep their native
    // Arrow/number keys. In particular, ArrowRight on a focused choice
    // must NOT move to another problem instead of selecting an answer.
    if (event.target.closest?.(
      "input, textarea, select, button, a, [contenteditable], [role=button], [role=tab], [role=radio]",
    )) return;
    const k = event.key.toLowerCase();
    if (k === "arrowright") press("#next");
    else if (k === "arrowleft") press("#previous");
    else if (k === "f") press("#flag");
    else if (k === "s") press("#star");
    else if (/^[1-9]$/.test(k)) {
      const radio = root.querySelectorAll("input[name=answer]")[Number(k) - 1];
      if (radio) radio.click();
    } else return;
    event.preventDefault();
  };
  document.addEventListener("keydown", keys);
  let touch;
  const swipeStart = (event) => {
    // Never turn a swipe on interactive controls or horizontally scrollable
    // LaTeX into unintended navigation; only blank question space swipes.
    touch = event.target.closest(
      "button, a, input, textarea, select, label, canvas, .answer-area, [contenteditable], .math-content, [role=button]",
    ) ? null : event.changedTouches[0];
  };
  const swipeEnd = (event) => {
    if (event.target.closest?.("canvas, .answer-area")) {touch=null;return;}
    if (!touch || document.documentElement.dataset.input !== "touch") return;
    const dx = event.changedTouches[0].clientX - touch.clientX,
      dy = event.changedTouches[0].clientY - touch.clientY;
    touch = null;
    if (Math.abs(dx) > 90 && Math.abs(dx) > Math.abs(dy) * 2)
      press(dx < 0 ? "#next" : "#previous");
  };
  const panel = root.querySelector("#question-panel");
  panel.addEventListener("touchstart", swipeStart, { passive: true });
  panel.addEventListener("touchend", swipeEnd, { passive: true });
  panel.addEventListener("touchcancel",()=>{touch=null;},{passive:true});
  onLeave(() => {
    if(!stopped)void sendUiState().catch(()=>{});
    clearTimeout(uiTimer);
    document.removeEventListener("keydown", keys);
    stopped = true;
    clearInterval(timer);
    clearTimeout(debounce);
    window.removeEventListener("beforeunload", unload);
    document.removeEventListener("visibilitychange", visibility);
    document.removeEventListener("session-cleared", sessionCleared);
    document.removeEventListener("stars-changed", syncStar);
    mobileNavObserver?.disconnect();
    window.removeEventListener("resize", syncMobileClearance);
    window.visualViewport?.removeEventListener("resize", syncMobileClearance);
    root.style.removeProperty("--runner-mobile-nav-clearance");
  });
  action(root, "#mobile-question-position", () => {
    const current = root.querySelector("#question-grid button.current");
    if (!current) return;
    current.focus({ preventScroll: true });
    current.scrollIntoView({ block: "center", behavior: scrollBehavior() });
  });
  action(root, "#previous", () => navigate(index - 1));
  action(root, "#next", () =>
    index === a.order.length - 1 ? submit() : navigate(index + 1),
  );
  action(root, "#submit", submit);
  action(root, "#retry-save", flush);
  action(root, "#resolve-conflict", async () => {
    const fresh = await api("getAttempt", { attemptId });
    const changes = [...pending];
    const savedAnswers = new Map();
    for (let i = 0; i < changes.length; i += 20) {
      const reply = await api("getAttemptQuestions", {
        attemptId,
        itemIds: changes.slice(i, i + 20).map(([id]) => id),
      });
      reply.items.forEach((item) => savedAnswers.set(item.itemId, item.answer));
    }
    const result = await dialog({
      title: "Another tab saved a response",
      body:
        changes
          .map(
            ([id, mine]) =>
              `<h3>Problem ${a.order.indexOf(id) + 1}</h3><p class="muted small">Server response</p><pre>${handwritingHTML(savedAnswers.get(id)?.value)??e(savedAnswers.get(id)?.value || "(empty)")}</pre><p class="muted small">Your unsaved response</p><pre>${handwritingHTML(mine.value)??e(mine.value || "(empty)")}</pre>`,
          )
          .join("") +
        `<p>Keep my responses replaces these saved responses with your text. Cancel leaves both unchanged.</p>`,
      confirm: "Keep my responses",
    });
    if (!result) return;
    a = fresh;
    clock();
    for (const [id, mine] of changes) {
      const saved = savedAnswers.get(id);
      answers.set(id, saved);
      pending.set(id, { value: mine.value, expectedRevision: saved.revision });
    }
    inflight = null;
    conflict = false;
    root.querySelector("#resolve-conflict").hidden = true;
    remember();
    await flush();
  });
  action(root, "#abandon", async () => {
    if (
      !(await confirmDialog(
        "End this attempt?",
        "This uses an attempt. You can view saved responses, but cannot resume it.",
        "End attempt",
      ))
    )
      return;
    await flush();
    await api("abandonAttempt", { attemptId });
    clearCursor();
    stopped = true;
    clearInterval(timer);
    pending.clear();
    clearRecovery(uid, attemptId);
    window.removeEventListener("beforeunload", unload);
    go(`results.html?id=${attemptId}`, { replace: true });
  });
  // Start the visible countdown before recovery prompts or network work.
  tick();
  timer = setInterval(tick, 1000);
  const recovery = loadRecovery(uid, attemptId);
  if (recovery?.changes?.length) {
    const valid =
      recovery.answerVersion === a.answerVersion &&
      (!a.deadlineAt || Date.parse(a.deadlineAt) > Date.parse(a._serverTime));
    if (
      valid &&
      (await dialog({
        title: "Restore unsaved text?",
        body: "<p>This tab kept text that was not yet confirmed by the server. Restore it and try saving now?</p>",
        confirm: "Restore text",
      }))
    ) {
      pending = new Map(
        recovery.changes.map((c) => [
          c.itemId,
          { value: c.value, expectedRevision: c.expectedRevision },
        ]),
      );
    } else clearRecovery(uid, attemptId);
  }
  try {
    await showQuestion();
  } catch (error) {
    if (!stopped) {
      ui.failure(question,error?.message||"Please check your connection.",true);
      question.querySelector("#retry-question")?.addEventListener("click", () => {
        showQuestion().catch((err) => saveLabel(err.message || "Could not load problem.", true));
      });
    }
  }
  if (pending.size) await flush().catch(() => {});
}
