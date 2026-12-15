import {onLeave} from "../core/router.js";
import {getSession} from "../firebase-client.js";
import { api, apiSWR } from "../services/api.js";
import {
  pageHead,
  empty,
  loading,
  linkButton,
  badge,
  e,
  date,
  points,
  pagination,
  message
} from "../components/ui.js";
export async function mount(root) {
  const canTeach = Boolean(getSession().capabilities.teach || getSession().capabilities.admin);
  let tab =
    location.hash === "#jobs" && canTeach ? "jobs" : location.hash === "#requests"
      ? "requests"
      : location.hash === "#updates"
        ? "updates"
        : "attempts";
  root.innerHTML =
    `<div class="tabs workspace-subnav" role="tablist" aria-label="Activity"><button role="tab" data-tab="attempts">Attempts</button><button role="tab" data-tab="requests">Access requests</button><button role="tab" data-tab="updates">Updates</button>${canTeach?'<button role="tab" data-tab="jobs">Jobs</button>':""}</div>` +
    pageHead("My activity", canTeach ? "Track attempts, access requests, updates and background jobs." : "Your attempts, access requests and updates.") +
    `<div data-message></div><div class="panel" id="activity-list"></div>`;
  const list = root.querySelector("#activity-list");
  const page = pagination(list, load);
  let loadId = 0, disposeJobs=null;
  async function load(cursor) {
    const stamp = cursor ? loadId : ++loadId;
    if (!cursor) {
      disposeJobs?.();disposeJobs=null;
      page(null);
      list.innerHTML = loading();
    }
    root.querySelector("[data-message]").replaceChildren();
    if(tab==="jobs"){page(null);const {mountJobs}=await import("../components/job-list.js");if(stamp!==loadId||tab!=="jobs")return;const dispose=await mountJobs(list,{valid:()=>stamp===loadId&&tab==="jobs"});if(stamp===loadId&&tab==="jobs")disposeJobs=dispose;else dispose?.();return;}
    const actionName = {
      attempts: "listMyAttempts",
      requests: "listMyApplications",
      updates: "listMyNotifications",
    }[tab];
    const params = {
      limit: 20,
      ...(cursor ? { cursor } : {}),
    };
    try {
    if (!cursor) {
      await apiSWR(actionName, params, (r) => stamp === loadId && render(r, null));
      return;
    }
    const result = await api(actionName, params);
    if (stamp === loadId) render(result, cursor);
    } catch(error) {
      if(stamp!==loadId || error.reason==="SESSION_CHANGED") return;
      if(!cursor) list.innerHTML=empty("Could not load this list","Try again using the button below.",'<button type="button" class="button secondary" data-retry-list>Retry</button>');
      list.querySelector("[data-retry-list]")?.addEventListener("click",()=>void load());
      message(root,error.message);
    }
    function render(result, cursor) {
      if (stamp !== loadId) return;
      if (!cursor) list.innerHTML = "";
    if (tab === "attempts")
      list.insertAdjacentHTML(
        "beforeend",
        result.items
          .map(
            (a) =>
              `<div class="list-row"><div class="row-main"><h3>${e(a.quizTitle)}</h3><p>Attempt ${a.ordinal} · ${a.attemptKind === "retry_incorrect" ? "Retry · " : ""}${date(a.startedAt)}</p></div><div class="actions">${badge(a.status === "active" ? "In progress" : a.gradeState === "pending_manual" ? "Pending marking" : a.status, a.status === "active" ? "blue" : "")}${a.scoreVisible && a.status !== "active" ? `<strong>${points(a.totals.score)} / ${points(a.totals.possible)}</strong>` : ""}${linkButton(a.status === "active" ? "Resume" : "Result", a.status === "active" ? `quiz.html?attempt=${a.attemptId}` : `results.html?id=${a.attemptId}`, "secondary")}</div></div>`,
          )
          .join(""),
      );
    else if (tab === "requests")
      list.insertAdjacentHTML(
        "beforeend",
        result.items
          .map(
            (p) =>
              `<div class="list-row"><div class="row-main"><h3>${e(p.quizTitle || "Quiz")}</h3><p>${date(p.requestedAt || p.updatedAt)}${p.decisionReason ? " · " + e(p.decisionReason) : ""}</p></div><div class="actions">${badge(p.accessStatus, p.accessStatus === "approved" ? "green" : p.accessStatus === "pending" ? "amber" : "")}${linkButton("View quiz", `quiz.html?id=${p.quizId}`, "secondary")}</div></div>`,
          )
          .join(""),
      );
    else
      list.insertAdjacentHTML(
        "beforeend",
        result.items
          .map(
            (n) =>
              `<div class="list-row"><div class="row-main"><h3>${e(n.title)}</h3><p>${date(n.createdAt)}</p></div><div class="actions">${n.quizId ? linkButton("Open", `quiz.html?id=${n.quizId}`, "secondary") : ""}${!n.readAt ? `<button class="button ghost" data-read="${e(n.id)}">Mark read</button>` : badge("Read")}</div></div>`,
          )
          .join(""),
      );
    if (!result.items.length && !cursor)
      list.innerHTML = empty(
        tab === "attempts"
          ? "No attempts yet"
          : tab === "requests"
            ? "No access requests"
            : "No updates",
        tab === "attempts"
          ? "Choose a quiz to get started."
          : "New activity will appear here.",
        tab === "attempts" ? linkButton("Browse quizzes", "quizzes.html") : "",
      );
    page(result.nextCursor);
    list.querySelectorAll("[data-read]").forEach(
      (b) =>
        (b.onclick = async () => {
          b.disabled = true;
          try {
            await api("markNotificationRead", { notificationId: b.dataset.read });
            b.replaceWith(document.createTextNode("Read"));
          } catch (error) {
            b.disabled = false;
            if (stamp === loadId) message(root, error.message);
          }
        }),
    );
    }
  }
  async function switchTab(value) {
    tab = value;
    history.replaceState(null,"",location.pathname+location.search+"#"+value);
    document.dispatchEvent(new Event("route-changed"));
    root
      .querySelectorAll("[data-tab]")
      .forEach((b) =>
        b.setAttribute("aria-selected", String(b.dataset.tab === tab)),
      );
    await load();
  }
  root
    .querySelectorAll("[data-tab]")
    .forEach(
      (b) =>
        (b.onclick = () =>
          b.dataset.tab !== tab && switchTab(b.dataset.tab).catch((err) => message(root, err.message))),
    );
  onLeave(()=>{++loadId;disposeJobs?.();});
  await switchTab(tab);
}
