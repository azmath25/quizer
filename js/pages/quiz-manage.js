import {openQuizPdf} from "../services/quiz-pdf.js";
import {announceJob} from "../services/job-receipts.js";
import { go,onLeave } from "../core/router.js";
import { api } from "../services/api.js";
import {
  empty,
  e,
  badge,
  date,
  points,
  field,
  textarea,
  bindForm,
  action,
  busy,
  message,
  confirmDialog,
  downloadBlob,
  toast,
  dialog,
  pagination,
  timezone
} from "../components/ui.js";
import {
  attemptRows,
  attemptTable,
  activityRows,
} from "../components/reports.js";
const localTime = (value) => {
  if (!value) return "";
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
};
export async function mount(root, session, ui) {
  const quizId = new URLSearchParams(location.search).get("id");
  if (!quizId) throw new Error("A quiz ID is required.");
  let data = await api("getQuizDraft", { quizId }),
    quiz = data.quiz,
    draft = data.draft,
    tab = location.hash.slice(1) || "content";
  const shareURL = new URL(`quiz.html?id=${encodeURIComponent(quizId)}`, location.href).href;
  if (!root.isConnected) return;
  ui.page(quizId, quiz);
  const host = root.querySelector("#manage-panel");
  let publicationTimer;onLeave(()=>clearTimeout(publicationTimer));
  async function refresh() {
    data = await api("getQuizDraft", { quizId });
    quiz = data.quiz;
    draft = data.draft;
  }
  async function showContent() {
    clearTimeout(publicationTimer);
    if (!host.isConnected || tab !== "content") return;
    const panel = ui.content(host, quizId, shareURL, data);
    if(quiz.publishingJobId){const jobId=quiz.publishingJobId;const check=async()=>{if(!root.isConnected||tab!=="content"||quiz.publishingJobId!==jobId)return;const node=panel.querySelector("#publication-status");if(!node)return;try{const j=await api("getJob",{jobId});if(!node.isConnected)return;node.textContent=(j.progress?.stage||j.status)+(j.progress?.total?" · "+j.progress.processed+"/"+j.progress.total:"")+(j.error?.message?" · "+j.error.message:"");panel.querySelector("#retry-job").hidden=j.status!=="failed";panel.querySelector("#cancel-job").hidden=j.status!=="failed";if(["succeeded","cancelled"].includes(j.status)){await refresh();if(root.isConnected&&tab==="content"){if(quiz.publishingJobId!==jobId)await showContent();else node.textContent="Job finished. Refresh this page to reconcile the quiz status.";}return;}if(["queued","running"].includes(j.status))publicationTimer=setTimeout(check,3000);}catch(err){if(node.isConnected)node.textContent="Job status unavailable: "+err.message;}};void check();}
    action(panel, "#copy-link", async () => {
      await navigator.clipboard.writeText(shareURL);
      message(root, "Quiz link copied.", "success");
    });
    action(panel, "#publish", async () => {
      if (
        !(await dialog({
          title: "Publish this draft?",
          body: `<p>${draft.itemOrder.length} problems will be published as ${quiz.visibility}, ${quiz.accessMode === "approval" ? "with teacher approval" : "with open access"}. Existing attempts keep their current version.</p>`,
          confirm: "Publish",
        }))
      )
        return;
      const job = await api("publishQuiz", {
        quizId,
        expectedVersion: quiz.version,
        expectedDraftVersion: draft.version,
      });
      if (job.unchanged) {
        message(root, "Already published · no changes. No job was created.", "info");
        return;
      }
      announceJob(job.jobId,"Publication");
      await refresh();
      await showContent();
    });
    action(panel, "#check-job", async () => {
      go("activity.html#jobs");
    });
    action(panel, "#retry-job", async () => {
      const jobId=quiz.publishingJobId;
      await api("retryJob", { jobId });
      announceJob(jobId,"Publication retry");
      await refresh();
      await showContent();
    });
    action(panel, "#cancel-job", async () => {
      if(!(await confirmDialog("Cancel failed publication?","The saved draft and previous published version are retained.","Cancel job")))return;
      await api("cancelJob", { jobId: quiz.publishingJobId });
      await refresh();
      await showContent();
    });
    action(panel, "#download-pdf", () => openQuizPdf(quizId));
    action(panel, "#duplicate", async () => {
      const job = await api("duplicateQuiz", {
        quizId,
        expectedVersion: quiz.version,
      });
      announceJob(job.jobId,"Quiz duplication");
    });
    action(panel, "#unpublish", async () => {
      if (
        !(await confirmDialog(
          "Unpublish this quiz?",
          "New attempts will stop. Existing attempts and results are retained.",
          "Unpublish",
        ))
      )
        return;
      await api("unpublishQuiz", { quizId, expectedVersion: quiz.version });
      await refresh();
      await showContent();
    });
    action(panel, "#trash", async () => {
      const restore = quiz.lifecycle === "trashed";
      const result = await api(restore ? "restoreQuiz" : "trashQuiz", {
        quizId,
        expectedVersion: quiz.version,
      });
      await refresh();
      await showContent();
      if (!restore)
        toast("Quiz moved to Trash", {
          label: "Undo",
          onAction: async () => {
            await api("restoreQuiz", { quizId, expectedVersion: result.version });
            await refresh();
            await showContent();
          },
        });
    });
    action(panel, "#backup", async () => {
      const job = await api("exportQuizBackup", { quizId });
      announceJob(job.jobId,"Export");
    });
    action(panel, "#revisions-load", async () => {
    const revisions = await api("listQuizRevisions", { quizId, limit: 25 });
    panel.querySelector("#revisions").innerHTML = revisions.items.length
      ? revisions.items
          .map(
            (v) =>
              `<div class="list-row"><div class="row-main"><h3>Revision ${v.revisionNumber} ${badge(v.state, v.id === quiz.publishedRevisionId ? "green" : "")}</h3><p>${v.itemCount} problems · ${points(v.totalPoints)} points · ${date(v.createdAt)}</p></div>${v.id === quiz.publishedRevisionId ? badge("Live", "blue") : ""}</div>`,
          )
          .join("")
      : empty("No published versions yet");
    });
  }
  async function showAccess() {
    const panel = ui.access(host, {
      quiz, opens: localTime(quiz.opensAt), closes: localTime(quiz.closesAt), zone: timezone(),
    });
    bindForm(panel.querySelector("#policy-form"), async (form) => {
      await api("setQuizAccessPolicy", {
        quizId,
        expectedVersion: quiz.version,
        visibility: form.get("visibility"),
        accessMode: form.get("accessMode"),
        opensAt: form.get("opensAt")
          ? new Date(form.get("opensAt")).toISOString()
          : null,
        closesAt: form.get("closesAt")
          ? new Date(form.get("closesAt")).toISOString()
          : null,
        maxAttempts: form.get("maxAttempts")
          ? Number(form.get("maxAttempts"))
          : null,
      });
      await refresh();
      message(
        panel.querySelector("#policy-form"),
        "Access settings saved.",
        "success",
      );
    });
    let participants = [],
      status = "pending";
    const list = panel.querySelector("#participants"),
      setPage = pagination(list, loadParticipants);
    async function loadParticipants(cursor) {
      const result = await api("listAccessRequests", {
        quizId,
        ...(status ? { status } : {}),
        limit: 25,
        ...(cursor ? { cursor } : {}),
      });
      if (!cursor) {
        participants = [];
        list.innerHTML = "";
      }
      participants.push(...result.items);
      list.insertAdjacentHTML(
        "beforeend",
        result.items
          .map(
            (p) =>
              `<div class="list-row"><input type="checkbox" data-pick="${e(p.uid)}" aria-label="Select ${e(p.displayName || p.uid)}"><div class="row-main"><h3>${e(p.displayName || p.uid)}</h3><p>${e(p.email)} · ${date(p.requestedAt || p.updatedAt)}</p>${p.requestMessage ? `<p class="access-message">${e(p.requestMessage)}</p>` : ""}${badge(p.accessStatus)} <small class="muted">${p.attemptCount} attempts · ${p.extraAttempts} extra</small></div><div class="actions">${p.accessStatus !== "approved" ? `<button class="button secondary small" data-decision="approve" data-uid="${e(p.uid)}">Approve</button>` : ""}${p.accessStatus === "pending" ? `<button class="button ghost small" data-decision="decline" data-uid="${e(p.uid)}">Decline</button>` : ""}${p.accessStatus === "approved" ? `<button class="button ghost small" data-decision="revoke" data-uid="${e(p.uid)}">Revoke</button><button class="button ghost small" data-extra="${e(p.uid)}">+ Attempt</button>` : ""}${["declined", "revoked"].includes(p.accessStatus) ? `<button class="button ghost small" data-decision="reopen" data-uid="${e(p.uid)}">Reopen</button>` : ""}</div></div>`,
          )
          .join(""),
      );
      if (!participants.length)
        list.innerHTML = empty("No participants in this view");
      setPage(result.nextCursor);
      list.querySelectorAll("[data-decision]").forEach(
        (b) =>
          (b.onclick = () =>
            busy(
              b,
              async () => {
                const p = participants.find((p) => p.uid === b.dataset.uid);
                const values = await dialog({
                  title: b.textContent + " access",
                  body: textarea(
                    "Reason (optional)",
                    "reason",
                    "",
                    'maxlength="500"',
                  ),
                  confirm: b.textContent,
                });
                if (!values) return;
                await api("decideQuizAccess", {
                  quizId,
                  targetUid: p.uid,
                  decision: b.dataset.decision,
                  expectedVersion: p.version,
                  reason: values.get("reason"),
                });
                await loadParticipants();
              },
              panel,
            )),
      );
      list.querySelectorAll("[data-extra]").forEach(
        (b) =>
          (b.onclick = () =>
            busy(
              b,
              async () => {
                const p = participants.find((p) => p.uid === b.dataset.extra),
                  values = await dialog({
                    title: "Grant extra attempts",
                    body:
                      field(
                        "Extra attempts",
                        "delta",
                        "number",
                        1,
                        'required min="1" max="100"',
                      ) +
                      textarea(
                        "Reason",
                        "reason",
                        "",
                        'required maxlength="500"',
                      ),
                    confirm: "Grant",
                  });
                if (!values) return;
                await api("addAttemptAllowance", {
                  quizId,
                  targetUid: p.uid,
                  delta: Number(values.get("delta")),
                  expectedVersion: p.version,
                  reason: values.get("reason"),
                });
                await loadParticipants();
              },
              panel,
            )),
      );
    }
    panel.querySelector("[name=status]").onchange = async (event) => {
      status = event.target.value;
      await loadParticipants();
    };
    for (const decision of ["approve", "decline"])
      action(panel, "#bulk-" + decision, async () => {
        const ids = [...list.querySelectorAll("[data-pick]:checked")].map(
          (n) => n.dataset.pick,
        );
        if (!ids.length) throw new Error("Select at least one participant.");
        const result = await api("bulkDecideQuizAccess", {
          quizId,
          decisions: ids.map((uid) => ({
            targetUid: uid,
            decision,
            expectedVersion: participants.find((p) => p.uid === uid).version,
            reason: "",
          })),
        });
        message(
          panel,
          `${result.results.filter((x) => x.ok).length} updated. ${result.results.filter((x) => !x.ok).length} could not be changed.`,
          result.results.some((x) => !x.ok) ? "warning" : "success",
        );
        await loadParticipants();
      });
    action(panel, "#join-link", async () => {
      const result = await api("createJoinLink", { quizId });
      const url = new URL(`access.html?token=${result.token}`, location.href)
        .href;
      panel.querySelector("#join-output").innerHTML =
        `<p class="link-output">${e(url)}</p><p class="muted small">Expires ${date(result.expiresAt)}</p><button class="button secondary" id="copy-join">Copy request link</button>`;
      action(panel, "#copy-join", async () => {
        await navigator.clipboard.writeText(url);
        message(root, "Request link copied.", "success");
      });
      await loadLinks();
    });
    async function loadLinks() {
      const links = await api("listJoinLinks", { quizId });
      panel.querySelector("#join-links").innerHTML = links.items
        .map(
          (l) =>
            `<div class="list-row"><div class="row-main"><p>Created ${date(l.createdAt)}</p><small>${l.revokedAt ? "Revoked" : "Expires " + date(l.expiresAt)}</small></div>${!l.revokedAt ? `<button class="button ghost small" data-revoke-link="${e(l.id)}">Revoke</button>` : ""}</div>`,
        )
        .join("");
      panel.querySelectorAll("[data-revoke-link]").forEach(
        (b) =>
          (b.onclick = () =>
            busy(
              b,
              async () => {
                await api("revokeJoinLink", {
                  quizId,
                  linkId: b.dataset.revokeLink,
                });
                await loadLinks();
              },
              panel,
            )),
      );
    }
    bindForm(panel.querySelector("#grant-form"), async (values) => {
      const { user } = await api("lookupParticipant", {
        quizId,
        exactEmail: values.get("email"),
      });
      const output = panel.querySelector("#lookup-result");
      output.innerHTML = user
        ? `<p>${e(user.displayName)} · ${e(user.email)}</p><button class="button primary" id="grant-access">Approve student</button>`
        : '<p class="muted small">No registered account with that email was found.</p>';
      action(output, "#grant-access", async () => {
        await api("grantQuizAccess", { quizId, targetUid: user.uid });
        output.innerHTML = '<p class="notice success">Access granted.</p>';
        await loadParticipants();
      });
    });
    list.innerHTML = empty("Participants not loaded", "Press Load participants to see requests and accounts.");
    panel.querySelector("#join-links").innerHTML = empty("Request links not loaded", "Press Load request links to view existing links.");
    action(panel, "#participants-load", () => loadParticipants());
    action(panel, "#links-load", () => loadLinks());
  }
  async function showResults() {
    // Results are potentially expensive; opening the tab is presentation-only.
    const panel = ui.results(host);
    let revisionId = "",
      rows = [];
    const list = panel.querySelector("#attempts"),
      setPage = pagination(list, load);
    let revisionsLoaded = false;
    async function loadRevisions() {
      if (revisionsLoaded) return;
      const data = await api("listQuizRevisions", { quizId, limit: 100 });
      const input = panel.querySelector('#result-filter select[name="revisionId"]');
      if (!input) return;
      input.replaceChildren(
        new Option("All revisions", ""),
        ...data.items.filter((r) => r.state === "ready")
          .map((r) => new Option(`Revision ${r.revisionNumber}`, r.id))
      );
      revisionsLoaded = true;
    }
    async function load(cursor) {
      const result = await api("listQuizAttempts", {
        quizId,
        ...(revisionId ? { revisionId } : {}),
        limit: 25,
        ...(cursor ? { cursor } : {}),
      });
      if (!cursor) {
        rows = [];
        list.innerHTML = attemptTable();
      }
      rows.push(...result.items);
      list
        .querySelector("tbody")
        .insertAdjacentHTML("beforeend", attemptRows(result.items));
      if (!rows.length)
        list.innerHTML = empty(
          "No submissions yet",
          "Students’ saved attempts will appear here.",
        );
      setPage(result.nextCursor);
    }
    async function stats() {
      const selected = revisionId || quiz.publishedRevisionId;
      if (!selected) {
        panel.querySelector("#statistics").innerHTML = "";
        return;
      }
      const s = await api("getQuizStatistics", {
        quizId,
        revisionId: selected,
      });
      panel.querySelector("#statistics").innerHTML = `<div class="stat-grid">${[
        [s.uniqueParticipants, "Students"],
        [s.completed, "Completed"],
        [s.pending, "Needs marking"],
        [
          s.averagePercentage === null
            ? "—"
            : points(s.averagePercentage) + "%",
          "Average final score",
        ],
      ]
        .map(
          ([n, label]) =>
            `<div class="stat"><strong>${n}</strong><span>${label}</span></div>`,
        )
        .join(
          "",
        )}</div><p class="muted small">${revisionId ? "Selected" : "Current published"} revision · ${s.finalCount} fully marked standard attempts in the average · ${date(s.asOf)}</p>`;
    }
    bindForm(panel.querySelector("#result-filter"), async (values) => {
      revisionId = values.get("revisionId");
      panel.querySelector("#problem-stats").innerHTML = "";
      panel.querySelector("#problem-stats-csv").hidden = true;
      await loadRevisions();
      await Promise.all([load(), stats()]);
    });
    let breakdown = null;
    const plain = (t) => String(t ?? "").replace(/\s+/g, " ").trim();
    action(panel, "#problem-stats-load", async () => {
      breakdown = await api("getQuizProblemStats", {
        quizId,
        ...(revisionId ? { revisionId } : {}),
      });
      panel.querySelector("#problem-stats-csv").hidden = !breakdown.problems.length;
      panel.querySelector("#problem-stats").innerHTML = breakdown.problems.length
        ? `<div class="table-wrap"><table><thead><tr><th>#</th><th>Problem</th><th>Correct</th><th>Common wrong answers</th></tr></thead><tbody>${breakdown.problems
            .map(
              (p) =>
                `<tr><td>${p.index}</td><td>${e(plain(p.statementLatex).slice(0, 90))}</td><td><div class="bar" role="img" aria-label="${p.percentCorrect ?? 0}% correct"><span style="width:${p.percentCorrect ?? 0}%"></span></div>${p.percentCorrect === null ? "—" : p.percentCorrect + "%"} <span class="muted small">(${p.correct}/${p.answered})</span></td><td>${p.commonWrong.map((w) => `${e(plain(w.answer))} <span class="muted small">×${w.count}</span>`).join("<br>") || "—"}</td></tr>`,
            )
            .join("")}</tbody></table></div><p class="muted small">Based on the ${breakdown.attemptsConsidered} most recent submitted standard attempts.</p>`
        : empty("No data yet", "Per-problem results appear after students submit.");
    });
    action(panel, "#problem-stats-csv", () => {
      const cell = (v) => {
        let t = String(v ?? "");
        if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;
        return '"' + t.replace(/"/g, '""') + '"';
      };
      const lines = [["Problem", "Statement", "Answered", "Correct", "Percent correct", "Common wrong answers"]].concat(
        breakdown.problems.map((p) => [
          p.index,
          plain(p.statementLatex),
          p.answered,
          p.correct,
          p.percentCorrect ?? "",
          p.commonWrong.map((w) => `${plain(w.answer)} (${w.count})`).join("; "),
        ]),
      );
      downloadBlob(lines.map((l) => l.map(cell).join(",")).join("\r\n"), "problem-results.csv", "text/csv");
    });
    action(panel, "#export-csv", async () => {
      const job = await api("exportQuizResults", {
        quizId,
        ...(revisionId ? { revisionId } : {}),
      });
      announceJob(job.jobId,"Export");
    });
    list.innerHTML = empty("Results not loaded", "Press Load results to see student attempts and statistics.");
    action(panel, "#results-load", async () => {
      await loadRevisions();
      await Promise.all([load(), stats()]);
    });
  }
  async function showHistory() {
    const panel = ui.history(host);
    const list = panel.querySelector(".history-feed"),
      setPage = pagination(list, load);
    list.innerHTML = empty("History not loaded",
      "Load the activity only when you need it, or download a CSV.");
    async function load(cursor) {
      const result = await api("getQuizHistory", {
        quizId,
        limit: 25,
        ...(cursor ? { cursor } : {}),
      });
      if (!cursor) list.innerHTML = "";
      list.insertAdjacentHTML("beforeend", activityRows(result.items));
      if (!result.items.length && !cursor)
        list.innerHTML = empty("No activity recorded");
      setPage(result.nextCursor);
    }
    action(panel, "#history-load", async () => {
      await load();
      panel.querySelector("#history-load").textContent = "Refresh history";
    });
    action(panel, "#history-download", async () => {
      const records = [];
      let cursor;
      const seen = new Set();
      // Explicit export only. Bound pagination to prevent unlimited calls.
      for (let page = 0; page < 100; page++) {
        const result = await api("getQuizHistory", {
          quizId, limit: 100, ...(cursor ? { cursor } : {}),
        });
        records.push(...result.items);
        if (!result.nextCursor) { cursor = null; break; }
        if (seen.has(result.nextCursor))
          throw new Error("History pagination repeated a cursor.");
        seen.add(result.nextCursor);
        cursor = result.nextCursor;
      }
      if (cursor) throw new Error(
        "More than 10,000 activity records. Narrow the export before retrying.");
      const cell = (v) => {
        let text = String(v ?? "");
        if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
        return '"' + text.replace(/"/g, '""') + '"';
      };
      const rows = [["Time", "Action", "Actor ID", "Role", "Target type", "Target ID"],
        ...records.map((r) => [r.occurredAt, r.action, r.actorId,
          r.actorRoleAtTime, r.targetType, r.targetId])];
      downloadBlob(rows.map((row) => row.map(cell).join(",")).join("\r\n"),
        "quiz-history.csv", "text/csv");
    });
  }
  async function show(value) {
    clearTimeout(publicationTimer);
    tab = ["content", "access", "results", "history"].includes(value)
      ? value
      : "content";
    root
      .querySelectorAll("[data-tab]")
      .forEach((b) => {
        b.tabIndex = b.dataset.tab === tab ? 0 : -1;
        b.setAttribute("aria-selected", String(b.dataset.tab === tab));
      });

    await {
      content: showContent,
      access: showAccess,
      results: showResults,
      history: showHistory,
    }[tab]();
  }
  root
    .querySelectorAll("[data-tab]")
    .forEach(
      (b) => (b.onclick = () => busy(b, () => show(b.dataset.tab), root)),
    );
  await show(tab);
}
