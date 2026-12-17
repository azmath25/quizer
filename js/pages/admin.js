import { api } from "../services/api.js";
import {
  select,
  textarea,
  bindForm,
  busy,
  message,
  dialog,
  e,
  badge,
  date,
  empty,
  pagination,
  linkButton,
} from "../components/ui.js";
import { activityRows } from "../components/reports.js";
export async function mount(root, session, ui) {
  let tab = "users";
  ui.page();
  const panel = root.querySelector("#admin-panel");
  async function users() {
    ui.panel(panel, "users");
    let search = "",
      rows = [];
    const list = panel.querySelector("#users-list"),
      setPage = pagination(list, load);
    let generation = 0;
    async function load(cursor) {
      const stamp = cursor ? generation : ++generation;
      if (!cursor) setPage(null);
      const result = await api("listUsers", {
        ...(search ? { search } : {}),
        limit: 25,
        ...(cursor ? { cursor } : {}),
      });
      if (stamp !== generation || !panel.contains(list)) return;
      if (!cursor) {
        rows = [];
        list.innerHTML = "";
      }
      rows.push(...result.items);
      list.insertAdjacentHTML(
        "beforeend",
        result.items
          .map(
            (u) =>
              `<div class="list-row"><span class="avatar">${e(u.displayName.slice(0, 1).toUpperCase())}</span><div class="row-main"><h3>${e(u.displayName)} ${badge(u.role, "blue")}</h3><p>${e(u.email)} · ${u.emailVerified ? "Verified" : "Unverified"} · ${e(u.accountStatus)}</p><details><summary class="small">Account ID</summary><code class="inline-code">${e(u.id)}</code></details></div><div class="actions"><button class="button secondary small" data-role="${e(u.id)}">Change role</button><button class="button secondary small" data-status="${e(u.id)}">${u.accountStatus === "disabled" ? "Enable" : "Disable"}</button><button class="button secondary small" data-ai-access="${e(u.id)}">AI access</button><button class="button ghost small" data-user-events="${e(u.id)}">Activity</button></div></div>`,
          )
          .join(""),
      );
      if (!rows.length) list.innerHTML = empty("No matching users");
      setPage(result.nextCursor);
      list.querySelectorAll("[data-role]").forEach(
        (b) =>
          (b.onclick = () =>
            busy(
              b,
              async () => {
                const user = rows.find((u) => u.id === b.dataset.role),
                  values = await dialog({
                    title: "Change account role",
                    body:
                      `<p>${e(user.displayName)} · ${e(user.email)}</p>` +
                      select(
                        "Role",
                        "role",
                        [
                          ["student", "Student"],
                          ["teacher", "Teacher"],
                          ["admin", "Administrator"],
                        ],
                        user.role,
                      ) +
                      textarea(
                        "Reason",
                        "reason",
                        "",
                        'required maxlength="500"',
                      ),
                    confirm: "Save role",
                  });
                if (!values) return;
                await api("setUserRole", {
                  targetUid: user.id,
                  role: values.get("role"),
                  expectedVersion: user.version,
                  reason: values.get("reason"),
                });
                await load();
              },
              root,
            )),
      );
      list.querySelectorAll("[data-status]").forEach(
        (b) =>
          (b.onclick = () =>
            busy(
              b,
              async () => {
                const user = rows.find((u) => u.id === b.dataset.status),
                  values = await dialog({
                    title:
                      (user.accountStatus === "disabled"
                        ? "Enable"
                        : "Disable") + " account",
                    body:
                      `<p>${e(user.displayName)} · ${e(user.email)}</p>` +
                      textarea(
                        "Reason",
                        "reason",
                        "",
                        'required maxlength="500"',
                      ),
                    confirm: "Save",
                    danger: user.accountStatus !== "disabled",
                  });
                if (!values) return;
                await api("setAccountStatus", {
                  targetUid: user.id,
                  status:
                    user.accountStatus === "disabled" ? "active" : "disabled",
                  expectedVersion: user.version,
                  reason: values.get("reason"),
                });
                await load();
              },
              root,
            )),
      );
      list.querySelectorAll("[data-ai-access]").forEach(b=>{
        b.onclick=()=>busy(b,async()=>{
          const targetUid=b.dataset.aiAccess,user=rows.find(u=>u.id===targetUid);
          const info=await api("getAiAccess",{targetUid});
          const values=await dialog({
            title:"AI access",
            body:"<p>"+e(user.displayName)+" · "+e(user.email)+"</p><p>Chat requests on "+e(info.day)+" UTC · "+info.chatRequests+"</p>"+
              select("Access within this role","access",[["on","Enabled"],["off","Disabled"]],info.enabled?"on":"off")+
              textarea("Reason for change","reason","","required maxlength=500"),
            confirm:"Save",
          });
          if(!values)return;
          const enabled=values.get("access")==="on";
          if(enabled===info.enabled)return;
          await api("setAiAccess",{targetUid,enabled,expectedVersion:info.version,reason:values.get("reason")});
          await load();
        },root);
      });
      list
        .querySelectorAll("[data-user-events]")
        .forEach(
          (b) =>
            (b.onclick = () =>
              switchTab("activity", { actorId: b.dataset.userEvents })),
        );
    }
    bindForm(panel.querySelector("form"), async (values) => {
      search = values.get("search");
      await load();
    });
    panel.querySelector("#users-list").innerHTML = empty("No data loaded", "Choose a search or press Search to load accounts.");
  }
  async function activity(initial = {}) {
    ui.panel(panel, "activity", initial.actorId);
    let filter = initial;
    const list = panel.querySelector(".history-feed"),
      setPage = pagination(list, load);
    let generation = 0;
    async function load(cursor) {
      const stamp = cursor ? generation : ++generation;
      if (!cursor) setPage(null);
      const result = await api("listActivity", {
        ...filter,
        limit: 25,
        ...(cursor ? { cursor } : {}),
      });
      if (stamp !== generation || !panel.contains(list)) return;
      if (!cursor) list.innerHTML = "";
      list.insertAdjacentHTML("beforeend", activityRows(result.items));
      if (!result.items.length && !cursor)
        list.innerHTML = empty("No matching activity");
      setPage(result.nextCursor);
    }
    bindForm(panel.querySelector("form"), async (values) => {
      const key =
        values.get("kind") === "actorRoleAtTime" ? "role" : values.get("kind");
      filter = values.get("value") ? { [key]: values.get("value") } : {};
      await load();
    });
    panel.querySelector(".history-feed").innerHTML = empty("No data loaded", "Press Apply to load activity records.");
  }
  async function content() {
    ui.panel(panel, "content");
    let filter = { kind: "quizzes", lifecycle: "active" };
    const list = panel.querySelector("#content-list"),
      setPage = pagination(list, load);
    let generation = 0;
    async function load(cursor) {
      const stamp = cursor ? generation : ++generation;
      if (!cursor) setPage(null);
      const result = await api("adminListContent", {
        ...filter,
        limit: 25,
        ...(cursor ? { cursor } : {}),
      });
      if (stamp !== generation || !panel.contains(list)) return;
      if (!cursor) list.innerHTML = "";
      list.insertAdjacentHTML(
        "beforeend",
        result.items
          .map(
            (row) =>
              `<div class="list-row"><div class="row-main"><h3>${e(row.title)}</h3><p>${e(row.ownerDisplayName || row.ownerId)} · ${date(row.updatedAt)} · ${e(row.lifecycle)}</p></div>${linkButton("Open", `${filter.kind === "quizzes" ? "quiz-manage" : "problem-edit"}.html?id=${row.id}`, "secondary")}</div>`,
          )
          .join(""),
      );
      if (!result.items.length && !cursor)
        list.innerHTML = empty("No matching content");
      setPage(result.nextCursor);
    }
    bindForm(panel.querySelector("form"), async (values) => {
      filter = Object.fromEntries([...values].filter(([, v]) => v));
      await load();
    });
    panel.querySelector("#content-list").innerHTML = empty("No data loaded", "Press Apply to load content records.");
  }
  async function jobs() {
    ui.panel(panel, "jobs");
    let status = "failed";
    const list = panel.querySelector("#jobs-list"),
      setPage = pagination(list, load);
    let generation = 0;
    async function load(cursor) {
      const stamp = cursor ? generation : ++generation;
      if (!cursor) setPage(null);
      const result = await api("listJobs", {
        status,
        limit: 25,
        ...(cursor ? { cursor } : {}),
      });
      if (stamp !== generation || !panel.contains(list)) return;
      if (!cursor) list.innerHTML = "";
      list.insertAdjacentHTML(
        "beforeend",
        result.items
          .map(
            (j) =>
              `<div class="list-row"><div class="row-main"><h3>${e(j.kind.replaceAll("_", " "))} ${badge(j.status, j.status === "failed" ? "red" : "")}</h3><p>${e(j.requestedBy)} · ${date(j.updatedAt)} · ${j.progress.processed}/${j.progress.total}</p><p class="inline-code">${e(j.id)}</p>${j.error ? `<p class="job-error">${e(j.error.message)}</p>` : ""}</div><div class="actions">${j.status === "failed" && j.kind !== "import" ? `<button class="button secondary" data-retry="${e(j.id)}">Retry job</button>` : ""}${["publish_quiz", "duplicate_quiz"].includes(j.kind) ? linkButton("Open quiz", `quiz-manage.html?id=${j.targetId}`, "ghost") : ""}</div></div>`,
          )
          .join(""),
      );
      if (!result.items.length && !cursor)
        list.innerHTML = empty("No jobs in this state");
      setPage(result.nextCursor);
      list.querySelectorAll("[data-retry]").forEach(
        (b) =>
          (b.onclick = () =>
            busy(
              b,
              async () => {
                await api("retryJob", { jobId: b.dataset.retry });
                await load();
              },
              root,
            )),
      );
    }
    bindForm(panel.querySelector("form"), async (values) => {
      status = values.get("status");
      await load();
    });
    panel.querySelector("#jobs-list").innerHTML = empty("No data loaded", "Press Refresh to load processing jobs.");
  }
  async function switchTab(value, initial) {
    tab = value;
    root
      .querySelectorAll("[data-tab]")
      .forEach((b) => {
        b.tabIndex = b.dataset.tab === tab ? 0 : -1;
        b.setAttribute("aria-selected", String(b.dataset.tab === tab));
      });

    await { users, activity, content, jobs }[tab](initial);
  }
  root
    .querySelectorAll("[data-tab]")
    .forEach(
      (b) => (b.onclick = () => b.dataset.tab !== tab && busy(b, () => switchTab(b.dataset.tab), root)),
    );
  await switchTab(tab);
}
