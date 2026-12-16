import {handwritingHTML} from "../components/handwriting.js";
import { getSession } from "../firebase-client.js";
import { go, onLeave } from "../core/router.js";
import {minutesBetweenDates} from "../core/date-time.js";
import { api } from "../services/api.js";
import { resolveImages } from "../services/assets.js";
import {quizCache,pinCache,cacheHints,restoreQuestion,storeQuestion,loadQuizImages,peekQuizImages} from "../services/quiz-cache.js";
import {
  pageHead,
  linkButton,
  empty,
  e,
  badge,
  points,
  date,
  field,
  textarea,
  bindForm,
  action,
  message,
  dialog,
} from "../components/ui.js";
import { latexHTML, typeset, clearMath } from "../components/math-content.js";
import {resolveAsset} from "../core.js";
const canUseMimoTeacherChat=s=>Boolean(s?.roleResolved&&s?.capabilities?.ai!==false&&s?.user?.emailVerified&&s.accountStatus==="active"&&(s.capabilities?.teach||s.capabilities?.admin));
const openAskAIPopup=options=>import("../components/ask-ai-popup.js").then(m=>m.openAskAIPopup(options));
export async function mount(root, session) {
  const attemptId = new URLSearchParams(location.search).get("id");
  if (!attemptId) throw new Error("A result ID is required.");
  const studentAI=session.capabilities.resultAi===true;
  const explain=async(index=null)=>{
    const {openResultExplanation}=await import("../components/result-explanation.js");
    if(root.isConnected&&getSession().epoch===session.epoch)openResultExplanation(attemptId,index);
  };
  const local=await quizCache(attemptId);
  if(!root.isConnected)return;
  local.persistImages=true;
  let offset = 0,
    current,
    nextOffset = null,
    poll, loadSequence = 0, disposed = false;
  const stopPoll = () => { disposed = true; ++loadSequence; clearTimeout(poll); };
  document.addEventListener("session-cleared", stopPoll, { once: true });
  onLeave(() => { stopPoll(); document.removeEventListener("session-cleared", stopPoll); });
  async function checkGrade(){
    if(disposed)return;
    if(document.hidden){poll=setTimeout(checkGrade,10000);return;}
    const stamp=loadSequence;
    try{
      const fresh=await api("getAttempt",{attemptId});
      if(disposed||stamp!==loadSequence)return;
      if(fresh.gradeState!==current.gradeState||fresh.gradeVersion!==current.gradeVersion||
         fresh.scoreVisible!==current.scoreVisible||fresh.solutionsVisible!==current.solutionsVisible){
        if(!["queued","running","not_started"].includes(fresh.gradeState)){await load();return;}
      }
    }catch{}
    if(!disposed&&stamp===loadSequence)poll=setTimeout(checkGrade,5000);
  }
  async function load(reset = true) {
    if (disposed) return;
    const stamp = ++loadSequence;
    clearTimeout(poll);
    const valid = () => !disposed && stamp === loadSequence;
    if (reset) offset = 0;
    const actionName = session.capabilities.admin
      ? "getAdminAttempt"
      : "getAttemptResult";
    const hints=cacheHints(local);
    const result=await api(actionName,{attemptId,offset,limit:10,...hints}).catch(error=>{
      if(!hints.cachedRevisionId||!/invalid.argument/i.test(error.code||""))throw error;
      return api(actionName,{attemptId,offset,limit:10});
    });
    if (!valid()) return;
    current = result.attempt;
    pinCache(local,current.quizRevisionId);
    result.items=result.items.map(row=>{const item=restoreQuestion(local,row);storeQuestion(local,item);return item;});
    nextOffset = result.nextOffset;
    if (reset) {
      const a = current,
        elapsed=minutesBetweenDates(a.startedAt,a.submittedAt),
        grading =
          ["queued", "running", "not_started", "failed"].includes(
            a.gradeState,
          ) && a.status !== "active";
      clearMath(root);
      root.innerHTML =
        pageHead(
          a.quizTitle,
          `${a.canGrade ? a.studentDisplayName + " · " : ""}Attempt ${a.ordinal} · ${a.attemptKind === "retry_incorrect" ? "Retry incorrect problems" : "Standard attempt"}`,
          linkButton(
            a.canGrade ? "Manage quiz" : "My activity",
            a.canGrade
              ? `quiz-manage.html?id=${a.quizId}#results`
              : "activity.html",
            "secondary",
          ),
        ) +
        `<div data-message></div><section class="result-summary">${a.status !== "active" && (grading || !a.scoreVisible) ? `<div class="score-line score-line--pending"><div class="score-ring score-ring--pending ${a.gradeState === "failed" ? "score-ring--failed" : ""}" role="status" aria-label="${a.gradeState === "failed" ? "Grading failed" : grading ? "Grading in progress" : "Waiting for score release"}"><div class="score-number">···</div></div><div class="score-description"><h2>${a.gradeState === "failed" ? "Grading needs attention" : grading ? "Calculating your result" : "Score awaiting release"}</h2><p>${a.gradeState === "failed" ? "Your submission is saved. The teacher can retry the failed grading job." : grading ? "Your submission was received. Results are being prepared." : "Your teacher has not released the score yet."}</p></div></div>` : ""}${a.status === "active" ? `<div class="notice">In progress · These are the student’s last server-saved responses. They may change before submission.</div>` : grading ? `<div class="notice">${a.gradeState === "failed" ? "Grading needs attention. The teacher can check the processing job." : "Your answers are submitted. Grading is in progress…"}</div>` : !a.scoreVisible ? '<div class="notice">Submitted · Your teacher has not released the score yet.</div>' : `<div class="score-line"><div class="score-ring ${a.settings?.passFailEnabled && a.gradeState === "final" && Number(a.totals.percentage) >= Number(a.settings.passPercentage ?? 50) ? "score-ring--pass" : ""}" style="--pct:${Math.max(0, Math.min(100, Number(a.totals.percentage) || 0))}" role="img" aria-label="${points(a.totals.percentage)} percent"><div class="score-number">${points(a.totals.score)} <small>/ ${points(a.totals.possible)}</small></div></div><div class="score-description"><h2>${a.gradeState === "pending_manual" ? "Provisional result" : "Result"}</h2><p>${points(a.totals.percentage)}% · ${a.gradeState === "pending_manual" ? `${a.totals.pending} written responses waiting for marking` : "Marking complete"}</p>${badge(a.status, a.status === "submitted" ? "green" : "")}${a.settings?.passFailEnabled && a.gradeState === "final" ? `<p class="result-verdict ${Number(a.totals.percentage) >= Number(a.settings.passPercentage ?? 50) ? "result-verdict--pass" : "result-verdict--fail"}">${Number(a.totals.percentage) >= Number(a.settings.passPercentage ?? 50) ? "Passed" : "Not passed"} · Pass mark ${Number(a.settings.passPercentage ?? 50)}%</p>` : ""}</div></div><div class="stat-grid">${[["correct", "Correct"], ["incorrect", "Incorrect"], ["skipped", "Unanswered"], ["partial", "Partial credit"], ...(a.totals.pending ? [["pending", "Pending"]] : [])].map(([key, label]) => `<div class="stat"><strong>${a.totals[key]}</strong><span>${label}</span></div>`).join("")}</div>`}<p class="muted small">Started ${date(a.startedAt)} · ${a.submittedAt ? "Submitted " + date(a.submittedAt) : "Last saved " + date(a.lastSavedAt)}${a.submittedAt && elapsed !== null ? " · " + elapsed + " minutes" : ""}</p>${a.provenance === "legacy_client_v1" ? '<p class="notice warning">Imported legacy result. This score was reported by the previous browser-based app; historical changes were not recorded.</p>' : ""}${a.terminationReason ? `<p class="notice warning">Teacher’s reason: ${e(a.terminationReason)}</p>` : ""}</section><div class="actions" id="result-actions">${a.canGrade && a.status !== "active" ? '<button class="button secondary" id="release-score">Release score</button><button class="button secondary" id="release-solutions">Release solutions</button><button class="button ghost" id="grade-history">Marking history</button>' : ""}${a.canGrade && a.status === "active" ? '<button class="button danger" id="terminate">End active attempt</button>' : ""}${!a.canGrade && a.provenance !== "legacy_client_v1" && a.status !== "active" && a.gradeState === "final" && a.scoreVisible ? '<button class="button secondary" id="retry">Retry incorrect / skipped</button>' : ""}${a.status !== "active" && (canUseMimoTeacherChat(session)||(studentAI&&a.scoreVisible&&!grading)) ? '<button type="button" class="button secondary" id="ask-ai-summary">Ask AI about results</button>' : ""}${!a.canGrade && ["submitted","timed_out"].includes(a.status) && a.order?.length && a.order.length<=100 ? '<button type="button" id="attempt-pdf" class="button secondary">Download PDF</button>' : ""}<button class="button ghost" id="refresh-result">Refresh</button></div><div class="section-head"><h2>Responses</h2><span class="muted small">${result.totalItems} problems</span></div><div id="review-list"></div><nav class="pager" id="result-pager" aria-label="Responses pages" hidden><button class="button secondary" id="prev-results" type="button">Previous</button><span class="muted small" id="page-label"></span><button class="button secondary" id="next-results" type="button">Next</button></nav>`;
      action(root, "#ask-ai-summary", () => {
        if(studentAI&&a.scoreVisible&&!grading)return explain();
        if (a.status === "active" || !canUseMimoTeacherChat(getSession())) return;
        const context = [
          "Quiz: " + a.quizTitle, "Attempt: " + a.ordinal,
          "Status: " + a.status,
          a.scoreVisible && a.totals ? "Visible score: " + a.totals.score + " / " + a.totals.possible + " (" + a.totals.percentage + "%)" : "Score not released.",
          a.scoreVisible && a.totals ? "Correct: " + a.totals.correct + "; incorrect: " + a.totals.incorrect + "; skipped: " + a.totals.skipped : "",
          "Do not infer hidden questions or answer keys.",
        ].filter(Boolean).join("\n");
        openAskAIPopup({ title: "Ask AI · Quiz results", context });
      });
      const pdf = root.querySelector("#attempt-pdf");
      if (pdf) pdf.onclick = async () => {
        if (pdf.disabled) return;
        const active = () => !disposed && pdf.isConnected && getSession().epoch === session.epoch;
        pdf.disabled = true;
        pdf.textContent = "Generating PDF…";
        pdf.setAttribute("aria-busy", "true");
        try {
          const {downloadAttemptPdf} = await import("../services/quiz-pdf.js");
          if (active()) await downloadAttemptPdf(attemptId, a.quizTitle, active);
        } catch (error) {
          if (active()) message(root, error.message || "Could not download PDF. Please retry.", "error");
        } finally {
          pdf.disabled = false;
          pdf.textContent = "Download PDF";
          pdf.removeAttribute("aria-busy");
        }
      };
      action(root, "#refresh-result", () => load());
      const turn = async (to) => {
        offset = to;
        await load(false);
        root.querySelector("#review-list")?.scrollIntoView({ block: "start" });
      };
      action(root, "#prev-results", () => turn(Math.max(0, offset - 10)));
      action(root, "#next-results", () => turn(nextOffset));
      action(root, "#retry", () => {
        // Retry gets the same untimed rules screen as a normal start.
        // Do not consume the attempt directly from the results page.
        go(`quiz.html?id=${encodeURIComponent(a.quizId)}&retry=${encodeURIComponent(attemptId)}`);
      });
      for (const kind of ["score", "solutions"])
        action(root, "#release-" + kind, async () => {
          if (
            !(await dialog({
              title: `Release ${kind}?`,
              body: "<p>The student will be able to see this information. Already viewed information cannot be taken back.</p>",
              confirm: "Release",
            }))
          )
            return;
          await api("releaseResults", {
            quizId: a.quizId,
            attemptIds: [attemptId],
            [kind]: true,
          });
          message(
            root,
            `${kind === "score" ? "Score" : "Solutions"} released.`,
            "success",
          );
        });
      action(root, "#terminate", async () => {
        const values = await dialog({
          title: "End active attempt",
          body: textarea(
            "Reason shown to the student",
            "reason",
            "",
            'required maxlength="500"',
          ),
          confirm: "End attempt",
          danger: true,
        });
        if (!values) return;
        await api("endActiveAttempt", {
          quizId: a.quizId,
          attemptId,
          reason: values.get("reason"),
        });
        await load();
      });
      action(root, "#grade-history", async () => {
        const events = await api("listGradeEvents", { attemptId, limit: 100 });
        await dialog({
          title: "Marking history",
          body: events.items.length
            ? events.items
                .map(
                  (v) =>
                    `<div class="history-row"><p>${date(v.occurredAt)} · ${e(v.actorId)}</p><p>${points(v.before.awarded)} → ${points(v.after.awarded)} points</p><p>${e(v.reason || "Initial marking")}</p></div>`,
                )
                .join("")
            : empty("No manual changes"),
          confirm: "Close",
        });
      });
      if (grading && a.gradeState !== "failed") {
        clearTimeout(poll);
        poll = setTimeout(checkGrade, 4000);
      } else clearTimeout(poll);
    }
    const list = root.querySelector("#review-list");
    if (!reset){clearMath(list);list.innerHTML="";}
    if (current.provenance === "legacy_client_v1" && reset) {
      list.innerHTML =
        '<p class="notice">The original problem version is unknown. These are the response values preserved by the previous app; no change history is available.</p>';
      if (current.legacyAnswersOmitted)
        list.insertAdjacentHTML(
          "beforeend",
          '<p class="notice warning">The old app omitted response text from this large result.</p>',
        );
      const legacy = await api("getLegacyResponses", { attemptId, limit: 100 });
      if (!valid()) return;
      list.insertAdjacentHTML(
        "beforeend",
        legacy.items
          .map(
            (r) =>
              `<section class="panel review-question"><h3>Original problem ID: ${e(r.originalQuestionId)}</h3><pre>${e(r.value)}</pre></section>`,
          )
          .join(""),
      );
    }
    const context={kind:"result",id:attemptId},bindings={},solutionBindings={};
    for(const item of result.items){
      for(const id of Object.values(item.questionAssetBindings||{}))bindings[id]=id;
      for(const id of Object.values(item.solution?.solutionAssetBindings||{}))solutionBindings[id]=id;
    }
    const placeholder="data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="80"><text x="10" y="42">Loading diagram…</text></svg>');
    const imageJob=Promise.all([
      loadQuizImages(local,bindings,context).catch(()=>({})),
      resolveImages(solutionBindings,context).catch(()=>({})),
    ]);
    const imageRows=[];
    for (const [i, item] of result.items.entries()) {
      const allBindings={...item.questionAssetBindings,...item.solution?.solutionAssetBindings};
      const images={...Object.fromEntries(Object.keys(allBindings).map(alias=>[alias,placeholder])),
        ...peekQuizImages(local,item.questionAssetBindings||{})};
      if (!valid()) return;
      const row = document.createElement("article");
      row.className = "panel review-question";
      const choiceAnswer =
        item.type === "choice"
          ? item.options.find((o) => o.id === item.answer.value)?.textLatex
          : null;
      row.innerHTML = `<div class="question-meta"><strong>PROBLEM ${offset + i + 1}</strong><div class="actions">${item.grade ? badge(item.grade.status, item.grade.status === "correct" ? "green" : item.grade.status === "incorrect" ? "red" : "amber") : ""}<span>${item.grade ? points(item.grade.awarded) + " / " : ""}${points(item.points)} points</span></div></div><div class="math-content">${latexHTML(item.statementLatex, images)}</div>${item.type === "choice" ? `<ol class="preview-options">${item.options.map((o, i) => `<li class="math-content">${String.fromCharCode(65 + i)}. ${latexHTML(o.textLatex, images)}</li>`).join("")}</ol>` : ""}<div class="review-answer"><div class="label">${current.status === "active" ? "Last saved response" : "Submitted response"}</div><div class="math-content">${(choiceAnswer!==null&&choiceAnswer!==undefined?latexHTML(choiceAnswer,images):(handwritingHTML(item.answer.value)??e(item.answer.value).replaceAll("\n","<br>"))) || '<span class="muted">Unanswered</span>'}</div></div><div class="actions"><span class="muted small">${item.answer.updatedAt ? "Saved " + date(item.answer.updatedAt) : "No saved response"}</span>${current.status !== "active" && (canUseMimoTeacherChat(session)||(studentAI&&current.solutionsVisible&&item.solution)) ? '<button type="button" class="button secondary small" data-ask-ai-result>Ask AI</button>' : ""}<button class="button ghost small" data-history>Change history</button></div>${item.grade?.feedbackLatex ? `<div class="notice"><strong>Teacher feedback</strong><div class="math-content">${latexHTML(item.grade.feedbackLatex)}</div></div>` : ""}${item.solution ? `<details class="answer-key"><summary>Answer and solution</summary>${item.type === "choice" ? `<p class="math-content">${latexHTML(item.options.find((o) => o.id === item.solution.correctOptionId)?.textLatex || "", images)}</p>` : `<p>${e(item.solution.acceptedAnswers.join(" or "))}</p>`}<div class="math-content">${latexHTML(item.solution.explanationLatex, images)}</div>${item.solution.rubricLatex ? `<h3>Marking rubric</h3><div class="math-content">${latexHTML(item.solution.rubricLatex, images)}</div>` : ""}</details>` : ""}${current.canGrade && current.status !== "active" && ["pending_manual", "final"].includes(current.gradeState) && (item.answerMode === "manual" || handwritingHTML(item.answer.value)) && item.answer.value.trim() ? `<form class="manual-grade stack"><h3>${item.grade?.manualPoints !== null ? "Correct this mark" : "Mark written response"}</h3><div class="form-grid">${field("Points", "points", "number", item.grade?.manualPoints ?? "", 'required min="0" max="' + item.points + '" step="any"')}${field("Correction reason", "reason", "text", "", 'maxlength="500" ' + (item.grade?.manualPoints !== null ? "required" : ""))}</div>${textarea("Feedback to student", "feedback", item.grade?.feedbackLatex || "", 'maxlength="30000" rows="3"')}<div data-message></div><div><button class="button primary">Save mark</button></div></form>` : ""}`;
      list.append(row);
      imageRows.push({row,item});
      if (!valid()) return;
      action(row, "[data-ask-ai-result]", () => {
        if(studentAI&&current.solutionsVisible&&item.solution)return explain(current.order.indexOf(item.itemId));
        if (current.status === "active" || !canUseMimoTeacherChat(getSession())) return;
        const visible = [
          "Problem " + (offset + i + 1), "Statement: " + item.statementLatex,
          item.type === "choice" ? "Choices:\n" + item.options.map((o,j) => String.fromCharCode(65+j) + ": " + o.textLatex).join("\n") : "",
        ].filter(Boolean).join("\n");
        openAskAIPopup({ title: "Ask AI · Problem " + (offset + i + 1), context: visible });
      });
      action(row, "[data-history]", async () => {
        const history = await api("getAnswerHistory", {
          attemptId,
          itemId: item.itemId,
          limit: 100,
        });
        await dialog({
          title: "Saved response history",
          body: history.items.length
            ? history.items
                .map(
                  (h) =>
                    `<div class="history-row"><p>Save ${h.revision} · ${date(h.savedAt)}</p><pre>${handwritingHTML(h.value)??e(item.type === "choice" ? (item.options.find((o) => o.id === h.value)?.textLatex ?? h.value) : h.value || "(empty)")}</pre></div>`,
                )
                .join("")
            : empty("No saved changes"),
          confirm: "Close",
        });
      });
      const form = row.querySelector("form");
      if (form)
        bindForm(form, async (values) => {
          await api("saveManualGrade", {
            attemptId,
            itemId: item.itemId,
            points: Number(values.get("points")),
            feedback: values.get("feedback"),
            reason: values.get("reason"),
            expectedGradeVersion: current.gradeVersion,
          });
          await load();
        });
    }
    void imageJob.then(([questions,solutions])=>{
      if(!valid())return;
      for(const {row,item} of imageRows){
        const links=Object.fromEntries([
          ...Object.entries(item.questionAssetBindings||{}).map(([alias,id])=>[alias,questions[id]]),
          ...Object.entries(item.solution?.solutionAssetBindings||{}).map(([alias,id])=>[alias,solutions[id]])
        ]);
        for(const img of row.querySelectorAll("img")){
          if(img.getAttribute("src")!==placeholder)continue;
          const url=resolveAsset(links,img.alt);
          if(url){img.src=url;img.loading="eager";}
          else{img.alt="Diagram unavailable. Refresh to retry.";img.removeAttribute("src");}
        }
      }
    });
    await typeset(list);
    if(!valid())return;
    const pager = root.querySelector("#result-pager");
    pager.hidden = nextOffset === null && offset === 0;
    root.querySelector("#prev-results").disabled = offset === 0;
    root.querySelector("#next-results").disabled = nextOffset === null;
    root.querySelector("#page-label").textContent =
      `Page ${Math.floor(offset / 10) + 1} of ${Math.max(1, Math.ceil(result.totalItems / 10))}`;
  }
  await load();

}
