import { watchSession, getSession } from "../firebase-client.js";
import { icon, e } from "./ui.js";
// Brand is the Home link. Each other destination appears only once in
// the active global navigation (or its compact More menu).
const links = [
  ["quiz", "quizzes.html", "Quizzes"],
  ["activity", "activity.html", "My activity"],
  ["jobs", "activity.html#jobs", "Jobs"],
  ["teach", "teaching.html", "Teaching"],
  ["ai", "ai.html", "AI Studio"],
  ["admin", "admin.html", "Admin"],
];
const THEMES = {
  light: { label: "Light", icon: "sun" },
  dark: { label: "Dark", icon: "moon" },
  system: { label: "System", icon: "monitor" },
};
const THEME_KEY = "mathquiz.theme.choice";
let currentThemeChoice = null;

function localAppearance() {
  try { return JSON.parse(localStorage.getItem("mathquiz.appearance") || "{}"); }
  catch { return {}; }
}
export function getPreferredTheme(preferences = {}) {
  if (currentThemeChoice && THEMES[currentThemeChoice]) return currentThemeChoice;
  try {
    const localChoice = localStorage.getItem(THEME_KEY);
    if (THEMES[localChoice]) return localChoice;
  } catch {}
  if (THEMES[preferences?.theme]) return preferences.theme;
  const cached = localAppearance().theme;
  return THEMES[cached] ? cached : "light";
}
function updateThemeSwitcher(theme) {
  const summary = document.querySelector("#theme-trigger");
  if (!summary) return;
  summary.innerHTML = icon(THEMES[theme].icon);
  summary.setAttribute("aria-label", "Appearance: " + THEMES[theme].label);
  summary.title = "Appearance: " + THEMES[theme].label;
  document.querySelectorAll("[data-theme-choice]").forEach((button) => {
    const selected = button.dataset.themeChoice === theme;
    button.setAttribute("aria-pressed", String(selected));
  });
}
const EQUATIONS = ["e^{iπ}+1=0", "∑ 1/n²=π²/6", "∫ x² dx", "a²+b²=c²", "φ=(1+√5)/2", "lim n→∞", "∇·F", "x=(-b±√Δ)/2a", "sin²+cos²=1", "dy/dx", "∞", "π", "√2", "n!"];
// The backdrop equations are deliberately plain decorative text (not MathJax).
// Creating the spans before math.css has loaded flashes unstyled text across
// the screen. Load BOTH backdrop styles before inserting any equation spans.
function appendBackdropStyle(href) {
  return new Promise((resolve, reject) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    link.onload = () => resolve();
    link.onerror = () => reject(new Error("Backdrop stylesheet failed: " + href));
    document.head.append(link);
  });
}

// The home page does not need MathJax to draw decorative equations.
// Fetch its pinned local bundle only AFTER the backdrop styles are ready.
// Other entry pages retain their normal MathJax setup for question rendering.
function loadHomeMathJax() {
  if (window.MathJax?.startup?.promise) return window.MathJax.startup.promise;
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "assets/mathjax.js";
    script.async = true;
    script.onload = () => {
      if (!window.MathJax?.startup?.promise)
        return reject(new Error("MathJax did not initialize."));
      window.MathJax.startup.promise.then(resolve, reject);
    };
    script.onerror = () => reject(new Error("MathJax download failed."));
    document.head.append(script);
  });
}

function mountBackdrop() {
  if (document.querySelector("#math-bg")) return;
  const stylesheetLoads = [
    appendBackdropStyle("assets/css/math.css?v=15"),
    appendBackdropStyle("assets/css/polish.css?v=15"),
  ];
  const stylesReady = Promise.all(stylesheetLoads);
  stylesReady.then(() => {
    if (document.querySelector("#math-bg")) return;
    const bg = document.createElement("div");
    bg.id = "math-bg";
    bg.setAttribute("aria-hidden", "true");
    bg.innerHTML = EQUATIONS.map((t, i) => `<span style="--x:${(i * 37 + 7) % 94}%;--d:${22 + ((i * 7) % 18)}s;--delay:${-i * 3.1}s;--s:${0.9 + ((i * 13) % 10) / 10}rem">${t}</span>`).join("");
    // The first visible frame is styled. A failed stylesheet means no
    // decorative animation, rather than an unstyled flash.
    document.body.prepend(bg);
  }).catch(() => {});
  if (document.body.dataset.page === "home") {
    // Scripts in index.html no longer download MathJax during HTML parsing.
    // Capture readiness synchronously so SPA navigation and render.typeset()
    // can await it even if a user opens a quiz immediately.
    window.mathQuizMathJaxReady = Promise.allSettled(stylesheetLoads)
      .then(loadHomeMathJax) // Never block quiz math on a failed decoration CSS.
      .catch(() => null);
  }
}
export function mountShell({ showAssistant = true, showBackdrop = true } = {}) {
  const existingHeader = document.querySelector("#site-header");
  if (existingHeader?.dataset.shellMounted === "true") return;
  if (existingHeader) existingHeader.dataset.shellMounted = "true";
  if (showBackdrop) mountBackdrop();
  const compactNavQuery = window.matchMedia?.("(min-width: 761px) and (max-width: 1100px)");
  const header = document.querySelector("#site-header");
  header.innerHTML = `<div class="header-inner"><a class="brand" href="index.html"><span class="brand-icon" aria-hidden="true"><svg viewBox="0 0 64 64"><path d="M43 17H21l11 15-11 15h22" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><circle class="brand-orbit" cx="46" cy="46" r="5" fill="var(--accent)"/></svg></span><span class="logo-flip-container" role="img" aria-label="Math Quiz"><span class="flip-card logo-flip-card"><span class="flip-face flip-face--front logo-face--small logo-face"><span class="logo-mark" aria-hidden="true">√</span><span class="logo-az">Math</span><span class="logo-math">Quiz</span></span><span class="flip-face flip-face--back logo-face--big logo-face"><span class="logo-mark" aria-hidden="true">√</span><span class="logo-az">Math</span><span class="logo-math">Quiz</span></span></span></span></a><nav aria-label="Main navigation" id="desktop-nav"></nav><div class="header-controls"><details class="theme-menu" id="theme-menu"><summary id="theme-trigger" class="theme-trigger" aria-label="Appearance: Light" title="Choose appearance">${icon("sun")}</summary><div class="theme-options" role="group" aria-label="Appearance"><button type="button" data-theme-choice="light" aria-pressed="false">${icon("sun")}<span>Light</span></button><button type="button" data-theme-choice="dark" aria-pressed="false">${icon("moon")}<span>Dark</span></button><button type="button" data-theme-choice="system" aria-pressed="false">${icon("monitor")}<span>System</span></button></div></details><a class="profile-link" href="profile.html" id="account-link">${icon("profile")}<span>Profile</span></a></div></div>`;
  let assistantModule=null;
  const draw = (s) => {
    const page = document.body.dataset.page;
    const AI_INTERFACE_ENABLED=s.capabilities.ai!==false;
    const disabled=s.capabilities.ai===false&&s.capabilities.resultAi!==true;
    if(disabled&&!document.body.hasAttribute("data-ai-disabled"))
      document.dispatchEvent(new Event("ai-access-revoked"));
    document.body.toggleAttribute("data-ai-disabled",disabled);
    const nav = links
      .filter(([key]) => key !== "ai" || AI_INTERFACE_ENABLED)
      .filter(([key]) => key !== "teach" || s.capabilities.teach)
      .filter(([key]) => key !== "admin" || s.capabilities.admin)
      .filter(([key]) => key !== "ai" || s.capabilities.teach || s.capabilities.admin)
      .filter(([key]) => key !== "activity" || !!s.user)
      .filter(([key]) => key !== "jobs" || s.capabilities.teach || s.capabilities.admin);
    const active = (url) => {
      const sectionByPage = {
        home: "index.html",
        catalog: "quizzes.html",
        quiz: "quizzes.html",
        access: "quizzes.html",
        activity: "activity.html",
        results: "activity.html",
        teaching: "teaching.html",
        "quiz-manage": "teaching.html",
        "quiz-editor": "teaching.html",
        problems: "teaching.html",
        "problem-edit": "teaching.html",
        guide: "teaching.html",
        ai: "ai.html",
        admin: "admin.html",
        profile: "profile.html",
        login: "login.html",
      };
      if(page==="activity"){
        if(url==="activity.html#jobs")return location.hash==="#jobs";
        if(url==="activity.html")return location.hash!=="#jobs";
      }
      return url === sectionByPage[page];
    };
    // At tablet widths keep the primary teacher destinations visible and
    // move secondary links to a single accessible More menu, not display:none.
    const compact = compactNavQuery?.matches === true;
    const primary = compact
      ? nav.filter(([key]) => key === "quiz" || key === "teach" || key === "ai")
      : nav;
    const secondary = compact
      ? nav.filter(([key]) => key !== "quiz" && key !== "teach" && key !== "ai")
      : [];
    const navLink = ([,url,label]) =>
      `<a href="${url}" ${active(url) ? 'aria-current="page"' : ""}>${e(label)}</a>`;
    document.querySelector("#desktop-nav").innerHTML =
      primary.map(navLink).join("") +
      (secondary.length
        ? `<details class="global-more ${secondary.some(([,url]) => active(url)) ? "has-current" : ""}">
            <summary aria-label="More destinations">More</summary>
            <div class="global-more-options">${secondary.map(navLink).join("")}</div>
          </details>`
        : "");
    const brand = document.querySelector(".brand");
    if (brand) {
      if (page === "home") brand.setAttribute("aria-current", "page");
      else brand.removeAttribute("aria-current");
    }
    const account = document.querySelector("#account-link");
    account.href = s.authResolved && !s.user ? "login.html" : "profile.html";
    if (active(s.authResolved && !s.user ? "login.html" : "profile.html")) account.setAttribute("aria-current", "page");
    else account.removeAttribute("aria-current");
    // The visible name is hidden only on narrow mobile headers.
    account.setAttribute("aria-label", s.authResolved && !s.user ? "Sign in" : "Profile");
    account.innerHTML = s.user
      ? `<span class="avatar">${e((s.profile?.displayName || s.user.email || "U").slice(0, 1).toUpperCase())}</span><span>${e((s.profile?.displayName || "Profile").split(" ")[0])}</span>`
      : `${icon("profile")}<span>${s.authResolved ? "Sign in" : "Profile"}</span>`;
    // Phone: the profile/avatar control is part of this ONE bottom navigation.
    // Teachers get a More menu for Profile, Activity and Admin when applicable,
    // avoiding six cramped, competing navigation items.
    const teacher = !!(s.capabilities.teach || s.capabilities.admin);
    const mobileLinks = [
      ["home", "index.html", "Home"],
      ["quiz", "quizzes.html", "Quizzes"],
      ...(s.capabilities.teach
        ? [["teach", "teaching.html", "Teaching"]]
        : s.user && !teacher ? [["activity", "activity.html", "Activity"]] : []),
      ...(AI_INTERFACE_ENABLED && teacher ? [["ai", "ai.html", "AI Studio"]] : []),
      ...(!teacher
        ? [["profile", s.user ? "profile.html" : "login.html", s.user ? "Profile" : "Sign in"]]
        : []),
    ];
    const mobileNav = document.querySelector("#mobile-nav");
    const mobileExtra = teacher
      ? [["profile", "profile.html", "Profile"],
         ["activity", "activity.html", "My activity"],
         ["jobs", "activity.html#jobs", "Jobs"],
         ...(s.capabilities.admin ? [["admin", "admin.html", "Admin"]] : [])]
      : [];
    mobileNav.style.setProperty("--mobile-items", String(mobileLinks.length + (mobileExtra.length ? 1 : 0)));
    mobileNav.innerHTML = mobileLinks.map(([key, url, label]) =>
      `<a href="${url}" ${active(url) ? 'aria-current="page"' : ""}>
        ${icon(key === "ai" ? "sparkles" : key)}<span>${e(label)}</span></a>`
    ).join("") + (mobileExtra.length
      ? `<details class="mobile-more ${mobileExtra.some(([,url]) => active(url)) ? "has-current" : ""}">
          <summary aria-label="More destinations">${icon("profile")}<span>More</span></summary>
          <div class="mobile-more-options">${mobileExtra.map(navLink).join("")}</div>
        </details>` : "");
    const footer = document.querySelector("#site-footer");
    footer.innerHTML = `<span>Math Quiz</span><span>${s.capabilities.teach ? '<a href="guide.html">LaTeX guide</a> · ' : ""}<a href="profile.html#appearance">Text size</a></span>`;
    applyAppearance(s.profile?.preferences || localAppearance());
    if (AI_INTERFACE_ENABLED && showAssistant && s.roleResolved && s.user?.emailVerified &&
        (s.capabilities.teach||s.capabilities.admin) && s.accountStatus==="active" && page!=="quiz")
      import("./assistant.js?v=18").then(m=>{assistantModule=m;const now=getSession();if(document.body.dataset.page!=="quiz")m.mountAssistant(now);}).catch(()=>{});
    else if(assistantModule)assistantModule.mountAssistant({...s,capabilities:{teach:false,admin:false}});
  };
  document.querySelector("#site-header").addEventListener("click", (event) => {
    const choice = event.target.closest("[data-theme-choice]");
    if (choice) {
      const theme = choice.dataset.themeChoice;
      if (!THEMES[theme]) return;
      currentThemeChoice = theme;
      try { localStorage.setItem(THEME_KEY, theme); } catch {}
      applyAppearance(getSession().profile?.preferences || localAppearance());
      document.querySelector("#theme-menu").open = false;
      return;
    }
    if (!event.target.closest("#theme-menu")) {
      document.querySelector("#theme-menu").open = false;
    }
  });
  document.addEventListener("click", (event) => {
    if (!event.target.closest("#theme-menu")) {
      const menu = document.querySelector("#theme-menu");
      if (menu) menu.open = false;
    }
    for (const menu of document.querySelectorAll(".global-more[open], .mobile-more[open]")) {
      if (!menu.contains(event.target) || event.target.closest("a[href]")) menu.open = false;
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    for (const menu of document.querySelectorAll(".global-more[open], .mobile-more[open]")) {
      menu.open = false;
      menu.querySelector("summary")?.focus();
    }
  });
  watchSession(draw);
  compactNavQuery?.addEventListener?.("change", () => draw(getSession()));
  document.addEventListener("route-changed", () => {
    draw(getSession());
    popLogo();
  });
}
export function applyAppearance(preferences = {}) {
  const saved = localAppearance();
  const theme = getPreferredTheme(preferences);
  const scale = Number(preferences.textScale ?? saved.textScale ?? 1);
  const textScale = [1, 1.125, 1.25].includes(scale) ? scale : 1;
  try {
    localStorage.setItem("mathquiz.appearance", JSON.stringify({ theme, textScale }));
  } catch {}
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.setProperty("--text-scale", String(textScale));
  updateThemeSwitcher(theme);
}

let popTimer;
function popLogo() {
  const card = document.querySelector(".logo-flip-card");
  if (!card) return;
  clearTimeout(popTimer);
  card.classList.remove("is-flipped");
  void card.offsetWidth;
  card.classList.add("is-flipped");
  popTimer = setTimeout(() => card.classList.remove("is-flipped"), 520);
}
