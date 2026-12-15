import {canUseMimoTeacherChat} from "../services/mimo-chat.js";
import { api, apiSWR } from "../services/api.js";
import {
  pageHead,
  linkButton,
  quizCard,
  empty,
  loading,
  select,
  e,
  badge,
  date,
  pagination,
  message
} from "../components/ui.js";
import { attemptRows, attemptTable } from "../components/reports.js";
export async function mount(root) {
  let tab =
      location.hash === "#requests"
        ? "requests"
        : location.hash === "#results"
          ? "results"
          : "quizzes",
    lifecycle = "active",
    pendingOnly = false;
  root.innerHTML =
    `<div class="tabs workspace-subnav" role="tablist" aria-label="Teaching workspace"><button data-tab="quizzes" role="tab">My quizzes</button><button data-tab="requests" role="tab">Access requests</button><button data-tab="results" role="tab">Results</button></div>` +
    pageHead(
      "Teaching",
      "Manage your quizzes, participants and marking.",
      linkButton("Problem bank", "problems.html", "secondary", "book") +
        linkButton("Create quiz", "upload.html", "primary", "plus") + linkButton("Jobs", "activity.html#jobs", "secondary") + (canUseMimoTeacherChat()?linkButton("AI Studio · document extraction", "ai.html?mode=job", "secondary"):""),
    ) +
    `<div class="toolbar" id="filters"></div><div data-message></div><div id="teaching-list"></div>`;
  const list = root.querySelector("#teaching-list"),
    filters = root.querySelector("#filters"),
    setPage = pagination(list, load);
  let loadId = 0;
  async function load(cursor) {
    const stamp = cursor ? loadId : ++loadId;
    if (!cursor) {
      setPage(null);
      list.innerHTML = loading();
    }
    root.querySelector("[data-message]").replaceChildren();
    const action =
      tab === "quizzes"
        ? "listMyQuizzes"
        : tab === "requests"
          ? "listTeacherRequests"
          : "listTeacherAttempts";
    const params = {
      limit: 20,
      ...(tab === "quizzes"
        ? { lifecycle }
        : tab === "results"
          ? { pendingOnly }
          : {}),
      ...(cursor ? { cursor } : {}),
    };
    try {
    if (!cursor) {
      await apiSWR(action, params, (r) => stamp === loadId && render(r, null));
      return;
    }
    const result = await api(action, params);
    if (stamp === loadId) render(result, cursor);
    } catch(error) {
      if(stamp!==loadId || error.reason==="SESSION_CHANGED") return;
      if(!cursor) list.innerHTML=empty("Could not load this list","Try again using the button below.",'<button type="button" class="button secondary" data-retry-list>Retry</button>');
      list.querySelector("[data-retry-list]")?.addEventListener("click",()=>void load());
      message(root,error.message);
    }
    function render(result, cursor) {
      if (stamp !== loadId) return;
      if (!cursor) {
      list.innerHTML = tab === "results" ? attemptTable() : "";
      list.className = tab === "quizzes" ? "grid" : "panel";
    }
    if (tab === "quizzes")
      list.insertAdjacentHTML(
        "beforeend",
        result.items.map((q) => quizCard(q, { management: true })).join(""),
      );
    else if (tab === "requests")
      list.insertAdjacentHTML(
        "beforeend",
        result.items
          .map(
            (p) =>
              `<div class="list-row"><div class="row-main"><h3>${e(p.displayName || p.uid)}</h3><p>${e(p.quizTitle)} · ${date(p.requestedAt)}</p>${p.requestMessage ? `<p class="access-message">${e(p.requestMessage)}</p>` : ""}</div><div class="actions">${badge(p.accessStatus, "amber")}${linkButton("Review request", `quiz-manage.html?id=${p.quizId}#access`, "secondary")}</div></div>`,
          )
          .join(""),
      );
    else
      list
        .querySelector("tbody")
        ?.insertAdjacentHTML("beforeend", attemptRows(result.items));
    if (!result.items.length && !cursor) {
      list.className = "panel";
      list.innerHTML = empty(
        tab === "quizzes"
          ? lifecycle === "trashed"
            ? "Trash is empty"
            : "No quizzes yet"
          : tab === "requests"
            ? "No pending requests"
            : "No submissions yet",
        tab === "quizzes"
          ? "Create a quiz from LaTeX, JSON or your problem bank."
          : tab === "requests"
            ? "Students’ access requests will appear here."
            : "Your students’ attempts will appear here.",
        tab === "quizzes" && lifecycle === "active"
          ? linkButton("Create quiz", "upload.html")
          : "",
      );
    }
    setPage(result.nextCursor);
    }
  }
  async function switchTab(value) {
    tab = value;
    root
      .querySelectorAll("[data-tab]")
      .forEach((b) =>
        b.setAttribute("aria-selected", String(b.dataset.tab === tab)),
      );
    filters.innerHTML =
      tab === "quizzes"
        ? select(
            "Show",
            "lifecycle",
            [
              ["active", "Active quizzes"],
              ["trashed", "Trash"],
            ],
            lifecycle,
          )
        : tab === "results"
          ? select(
              "Show",
              "pending",
              [
                ["all", "All submissions"],
                ["pending", "Needs marking"],
              ],
              pendingOnly ? "pending" : "all",
            )
          : "";
    filters.hidden = !filters.innerHTML;
    filters
      .querySelector("select")
      ?.addEventListener("change", async (event) => {
        if (tab === "quizzes") lifecycle = event.target.value;
        else pendingOnly = event.target.value === "pending";
        await load();
      });
    await load();
  }
  root
    .querySelectorAll("[data-tab]")
    .forEach(
      (b) =>
        (b.onclick = () =>
          b.dataset.tab !== tab && switchTab(b.dataset.tab).catch((err) => message(root, err.message))),
    );
  await switchTab(tab);
}
