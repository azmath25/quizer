const css = (...names) =>
  names.map((n) => (n.includes("/") ? `assets/css/${n}.css` : `assets/css/pages/${n}.css`));
export const routes = {
  "index.html": ["home", "Home", css("home", "reports")],
  "quizzes.html": ["catalog", "Quizzes", css("catalog")],
  "login.html": ["login", "Sign in", css("account")],
  "profile.html": ["profile", "Profile", css("account")],
  "activity.html": ["activity", "My activity", css("reports")],
  "teaching.html": ["teaching", "Teaching", css("reports")],
  "quiz-manage.html": ["quiz-manage", "Manage quiz", css("reports")],
  "problems.html": ["problems", "Problem bank", [...css("editor"), "assets/css/problem-card.css"]],
  "problem-edit.html": ["problem-edit", "Edit problem", css("editor")],
  "upload.html": ["quiz-editor", "Quiz editor", css("editor", "quiz")],
  "quiz.html": ["quiz", "Quiz", css("quiz")],
  "results.html": ["results", "Results", css("quiz")],
  "access.html": ["access", "Request access", css("account")],
  "admin.html": ["admin", "Administration", css("admin", "reports")],
  "ai.html": ["ai", "AI Studio", ["assets/css/ai-chat-rich.css", "assets/css/math.css", "assets/css/polish.css", "assets/css/ai-workspace-native.css"], "ai-studio"],
  "guide.html": ["guide", "LaTeX guide", css("editor")],
};
const base = new URL(".", location.href);
let render = null,
  token = 0,
  lastHref = location.href,
  cleanups = [],
  guards = [];
const modules = new Map();

export const fileOf = (url) =>
  url.pathname.slice(base.pathname.length) || "index.html";
export function resolve(href) {
  try {
    const url = new URL(href, location.href);
    if (
      url.origin !== base.origin ||
      !url.pathname.startsWith(base.pathname) ||
      !routes[fileOf(url)]
    )
      return null;
    return url;
  } catch {
    return null;
  }
}
export const isStale = (t) => t !== token;
export const onLeave = (fn) => cleanups.push(fn);
export const onLeaveGuard = (fn) => guards.push(fn);
export const loadModule = (file) => {
  if (!routes[file]) return Promise.reject(new Error("Unknown route."));
  if (!modules.has(file))
    modules.set(
      file,
      import(`../pages/${(routes[file][3] || routes[file][0])}.js?v=15`).catch((error) => {
        modules.delete(file);
        throw error;
      }),
    );
  return modules.get(file);
};
let warmer = () => {};
export const setWarmer = (fn) => (warmer = fn);
export function prefetch(href) {
  const url = resolve(href);
  if (!url) return;
  const file = fileOf(url);
  loadModule(file).catch(() => {});
  warmer(file);
}
function leave() {
  const fns = cleanups;
  cleanups = [];
  guards = [];
  document.querySelectorAll("dialog[open]").forEach((d) => d.close());
  for (const fn of fns)
    try {
      fn();
    } catch {}
}
const styleLoads = new WeakMap();
const stylePath = href => new URL(href, base).pathname;
async function ensureCSS(hrefs, t) {
  const wanted = new Set(hrefs.map((h) => new URL(h, base).href)),
    links = [...document.querySelectorAll("link[data-route-css]")];
  const wantedPaths = new Set([...wanted].map(stylePath));
  await Promise.all([...wanted].map(href => {
    const existing = links.find(l => stylePath(l.href) === stylePath(href));
    if (existing) return styleLoads.get(existing) || Promise.resolve();
    const l = document.createElement("link");
    l.rel = "stylesheet"; l.href = href; l.dataset.routeCss = "";
    const ready = new Promise(done => {
      l.onload = l.onerror = done;
      setTimeout(done, 3000);
    });
    styleLoads.set(l, ready);
    document.head.append(l);
    return ready;
  }));
  if (isStale(t)) return;
  for (const l of document.querySelectorAll("link[data-route-css]"))
    if (!wantedPaths.has(stylePath(l.href))) l.remove();
}
async function show(file, t) {
  const [page, title, styles] = routes[file];
  // Static module and CSS transfers can run concurrently.
  void loadModule(file).catch(() => {});
  await ensureCSS(styles, t);
  if (isStale(t)) return;
  document.body.dataset.page = page;
  document.title = `${title} · Quizer`;
  document.dispatchEvent(new Event("route-changed"));
  await render(page, file, t);
}
// A workspace can change its own deep link without leaving the mounted page.
export function replaceRouteURL(href) {
  const url = resolve(href);
  if (!url || fileOf(url) !== fileOf(new URL(location.href))) return;
  history.replaceState(null, "", url.href);
  lastHref = url.href;
}
export function currentGuardOk() {
  for(const guard of guards){const reason=guard();if(reason&&!confirm(typeof reason==="string"?reason:"Leave this page? Unsaved changes will be lost."))return false;}
  return true;
}
export async function go(href, { replace = false } = {}) {
  const url = resolve(href);
  if (!url || !render) {
    location[replace ? "replace" : "assign"](href);
    return;
  }
  if (!currentGuardOk()) return;
  leave();
  const t = ++token;
  history[replace ? "replaceState" : "pushState"](null, "", url.href);
  lastHref = url.href;
  scrollTo(0, 0);
  await show(fileOf(url), t);
}
export async function startRouter(renderPage) {
  render = renderPage;
  const first = fileOf(new URL(location.href));
  for (const l of document.querySelectorAll('link[href*="css/pages/"],link[href*="css/problem-card.css"],link[href*="css/ai-chat-rich.css"],link[href*="css/ai-workspace-native.css"],link[href*="css/math.css"],link[href*="css/polish.css"]'))
    l.dataset.routeCss = "";
  document.addEventListener("click", (event) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const a = event.target.closest?.("a[href]");
    if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download"))
      return;
    const url = resolve(a.href);
    if (!url) return;
    const here = new URL(location.href);
    if (fileOf(url) === "ai.html" && url.href === here.href) { event.preventDefault(); return; }
    if (fileOf(url) === fileOf(here) && url.search === here.search &&
        (url.hash === here.hash || fileOf(url)!=="activity.html")) return;
    lastHref = here.href;
    event.preventDefault();
    go(url.href);
  });
  const warm = (event) => {
    const a = event.target.closest?.("a[href]");
    if (a) prefetch(a.href);
  };
  document.addEventListener("pointerover", warm, { passive: true });
  document.addEventListener("touchstart", warm, { passive: true });
  addEventListener("popstate", () => {
    const url = resolve(location.href);
    if (!url) return location.reload();
    if (!currentGuardOk()) {
      history.pushState(null, "", lastHref);
      return;
    }
    leave();
    lastHref = location.href;
    show(fileOf(url), ++token);
  });
  await show(first, ++token);
}
