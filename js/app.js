import "./core/device.js";
import {
  initFirebase,
  getSession,
  watchSession,
  logout,
} from "./firebase-client.js";
import { mountShell } from "./components/shell.js";
import {
  loading,
  pageHead,
  empty,
  linkButton,
  notice,
} from "./components/ui.js";
import { canUseMimoTeacherChat } from "./services/mimo-chat.js";
import { loginURL } from "./core/navigation.js";
import { startRouter, go, isStale, loadModule } from "./core/router.js";
const pages = {
  home: "guest",
  catalog: "guest",
  login: "guest",
  profile: "user",
  ai: "teacher",
  activity: "user",
  teaching: "teacher",
  "quiz-manage": "teacher",
  problems: "teacher",
  "problem-edit": "teacher",
  "quiz-editor": "teacher",
  quiz: "guest",
  results: "user",
  access: "guest",
  admin: "admin",
  guide: "teacher",
};
const main = document.querySelector("main");
mountShell();
main.innerHTML = loading("Opening your workspace…");
// Download the active route module in parallel with Firebase initialization.
const initialFile = location.pathname.split("/").at(-1) || "index.html";
void loadModule(initialFile).catch(() => {});
await initFirebase();
let page = "",
  session = getSession(),
  mounted = false,
  waitingForPermissions = false;
function roleSettled() {
  const s = getSession();
  if (!s.user || s.roleResolved || s.status === "error") return Promise.resolve();
  return new Promise((done) => {
    let stop = () => {};
    const finish = () => { clearTimeout(timeout); queueMicrotask(() => stop()); done(); };
    const timeout = setTimeout(finish, 12000);
    stop = watchSession((n) => {
      if (!n.user || n.roleResolved || n.status === "error") finish();
    });
  });
}
async function renderPage(name, file, token) {
  page = name;
  mounted = false;
  const root = document.createElement("div");
  main.replaceChildren(root);
  root.innerHTML = loading("Opening your workspace…");
  await roleSettled();
  if (isStale(token)) return;
  session = getSession();
  const permission = pages[page];
  if (session.user && !session.roleResolved && session.status !== "error") {
    waitingForPermissions = true;
    root.innerHTML = pageHead("Checking account permissions") + notice("Account verification is taking longer than expected. Try again when your connection is available.", "warning") + `<button class="button secondary" id="reload">Try again</button>`;
    root.querySelector("#reload").onclick = () => location.reload();
    return;
  }
  if (["unconfigured", "error"].includes(session.status)) {
    root.innerHTML =
      pageHead(page === "home" ? "Home" : "Quiz service unavailable") +
      `<section class="panel">${empty(session.status === "unconfigured" ? "The quiz service is not connected yet" : "Could not load your account", session.error, `<button class="button secondary" id="reload">Try again</button>${session.user ? '<button class="button secondary" id="sign-out">Sign out</button>' : ""}`)}</section>`;
    document.querySelector("#reload").onclick = () => location.reload();
    if (root.querySelector("#sign-out"))
      root.querySelector("#sign-out").onclick = logout;
  } else if (permission !== "guest" && !session.user)
    go(loginURL(), { replace: true });
  else if (session.accountStatus === "disabled") {
    root.innerHTML =
      notice("This account has been disabled. Contact the site owner.", "error") +
      `<button class="button secondary" id="sign-out">Sign out</button>`;
    root.querySelector("#sign-out").onclick = logout;
  } else if (
    (permission === "teacher" && !session.capabilities.teach) ||
    (permission === "admin" && !session.capabilities.admin) ||
    (page === "ai" && !canUseMimoTeacherChat(session))
  )
    root.innerHTML =
      pageHead("Access restricted") +
      empty(
        "This page is for " +
          (permission === "admin" ? "administrators" : "teachers"),
        session.user?.emailVerified
          ? "Ask an administrator to grant the required role."
          : "Verify your email address from your profile.",
        linkButton("Open profile", "profile.html"),
      );
  else {
    try {
      const controller = await loadModule(file);
      if (isStale(token)) return;
      await controller.mount(root, session, token);
      if (!isStale(token)) {
        mounted = true;
        if (page !== "login" && page !== "ai" && session.user && session.accountStatus === "active")
          setTimeout(() => import("./components/tour.js?v=13").then((m) => m.startTour(session)).catch(() => {}), 1200);
      }
    } catch (error) {
      if (isStale(token)) return;
      root.innerHTML =
        pageHead("Could not open this page") +
        notice(error.message, "error") +
        linkButton("Go home", "index.html", "secondary");
    }
  }
}
watchSession((next) => {
  if (page === "login" || !page) return;
  if (waitingForPermissions && next.status === "ready" && next.roleResolved) {
    location.reload();
    return;
  }
  if (mounted && (!next.roleResolved || next.status === "error")) {
    mounted = false;
    waitingForPermissions = true;
    main.innerHTML = next.status === "error" ? notice(next.error || "Could not verify your permissions. Reload to retry.", "error") : loading("Checking your permissions…");
    return;
  }
  if (!mounted) return;
  if (
    next.user?.uid !== session.user?.uid ||
    next.role !== session.role ||
    next.accountStatus !== session.accountStatus
  ) {
    mounted = false;
    main.replaceChildren();
    location.reload();
  }
});
// Keep route-module prefetching (static JS/CSS only), but never fetch
// dashboard/catalog/activity/bank/teaching DATA for pages the user did not
// explicitly visit. On low concurrency/cloud plans these speculative calls
// compete with the foreground quiz and increase both latency and cost.
await startRouter(renderPage);
document.addEventListener("click", (event) => {
  const pdf=event.target.closest("[data-quiz-pdf]");
  if(pdf){
    event.preventDefault();
    void import("./services/quiz-pdf.js").then(({openQuizPdf})=>{
      if(pdf.isConnected)return openQuizPdf(pdf.dataset.quizPdf);
    }).catch(()=>{if(pdf.isConnected)pdf.textContent="PDF unavailable. Retry";});
    return;
  }
  const back = event.target.closest(".qc-back");
  if (back) {
    go(back.closest(".quiz-card").querySelector("a[href]").getAttribute("href"));
    return;
  }
  const image = event.target.closest(".math-content img");
  if (!image) return;
  const d = document.createElement("dialog");
  d.className = "image-dialog";
  const close = document.createElement("button");
  close.className = "button secondary";
  close.textContent = "Close image";
  close.onclick = () => d.close();
  const copy = image.cloneNode();
  copy.loading = "eager";
  d.append(close, copy);
  document.body.append(d);
  d.addEventListener("close", () => d.remove(), { once: true });
  d.showModal();
});
