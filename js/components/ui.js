import { scrollBehavior } from "../core/device.js";
import {parseDateTime} from "../core/date-time.js";
import { escapeHTML as e } from "../common.js";
import { errorMessage } from "../firebase-client.js";
export { e };
const paths = {
  snip: "M9 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M8 8l12 12 M8 16 20 4",
  crop: "M3 6h3V3 M18 3v3h3 M21 18h-3v3 M6 21v-3H3 M9 9h6v6H9z",
  attach: "M20 12l-8 8a6 6 0 0 1-8-9l9-9a4 4 0 0 1 6 6l-9 9a2 2 0 0 1-3-3l8-8",
  menu: "M4 6h16 M4 12h16 M4 18h16",
  more: "M5 12h.1 M12 12h.1 M19 12h.1",
  chevronRight: "m9 6 6 6-6 6",
  chevronLeft: "m15 6-6 6 6 6",
  archive: "M3 4h18v4H3z M5 8v12h14V8 M10 12h4",
  home: "m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z",
  quiz: "M7 3h10v3H7z M5 5H3v16h18V5h-2 M7 11h10 M7 16h7",
  activity: "M4 18V6 M10 18V10 M16 18V3 M22 21H2",
  profile: "M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M4 21v-3a8 8 0 0 1 16 0v3",
  teach: "m2 8 10-5 10 5-10 5z M6 10v7c4 3 8 3 12 0v-7 M22 8v9",
  admin: "M12 3 3 7v5c0 5 5 8 9 10 4-2 9-5 9-10V7z M8 12l3 3 5-6",
  plus: "M12 5v14 M5 12h14",
  arrow: "M5 12h14 M13 6l6 6-6 6",
  upload: "M12 16V3 M7 8l5-5 5 5 M4 16v5h16v-5",
  clock: "M12 7v5l3 2 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0",
  book: "M3 4h7l2 2 2-2h7v16h-7l-2 2-2-2H3z M12 6v16",
  check: "m5 12 4 4L19 6",
  search: "M16 16l5 5 M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0",
  sun: "M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l2 2 M17 17l2 2 M5 19l2-2 M17 7l2-2 M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0",
  moon: "M20 15A8 8 0 0 1 9 4a8 8 0 1 0 11 11Z",
  monitor: "M4 4h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z M8 22h8 M12 19v3",
  flag: "M5 22V3h14l-3 5 3 5H5",
  star: "m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z",
  copy: "M9 9h11v11H9z M5 15V4h11",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  download: "M12 4v11 M7 11l5 5 5-5 M5 20h14",
  bulb: "M9 18h6 M10 21h4 M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z",
  sparkles: "m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z M19 17l.8 2.2L22 20l-2.2.8L19 23l-.8-2.2L16 20l2.2-.8z M4 2l.7 1.3L6 4l-1.3.7L4 6l-.7-1.3L2 4l1.3-.7z",
  edit: "M4 20h4L19 9l-4-4L4 16z M13 7l4 4",
  trash: "M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 10v7 M14 10v7",
  share:
    "M8.5 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0 M20.5 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0 M20.5 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0 M8.2 10.8l7.6-3.6 M8.2 13.2l7.6 3.6",
  flip: "M4 12a8 8 0 0 1 14-5 M18 3v4h-4 M20 12a8 8 0 0 1-14 5 M6 21v-4h4",
  external: "M14 4h6v6 M20 4l-9 9 M18 14v6H4V6h6",
  restore: "M4 12a8 8 0 1 0 3-6.2 M4 4v5h5",
  close: "M5 5l14 14 M19 5 5 19",
  refresh:
    "M20 7V2 M20 7h-5 M4 17v5 M4 17h5 M20 7a9 9 0 0 0-16 2 M4 17a9 9 0 0 0 16-2",
};
export const icon = (name) =>
  `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name] || paths.quiz}"/></svg>`;
export const badge = (value, tone = "") =>
  `<span class="badge ${e(tone)}">${e(String(value).replaceAll("_", " "))}</span>`;
export const pageHead = (title, description = "", actions = "") =>
  `<div class="page-heading"><div><h1>${e(title)}</h1>${description ? `<p>${e(description)}</p>` : ""}</div>${actions ? `<div class="actions">${actions}</div>` : ""}</div>`;
export const linkButton = (label, url, tone = "primary", symbol = "") =>
  `<a class="button ${tone}" href="${e(url)}">${symbol ? icon(symbol) : ""}${e(label)}</a>`;
export const empty = (title, description = "", action = "") =>
  `<div class="empty"><div class="empty-icon">${icon("quiz")}</div><h3>${e(title)}</h3>${description ? `<p>${e(description)}</p>` : ""}${action}</div>`;
export const loading = (message = "Loading…") =>
  `<div class="loading" role="status" aria-label="${e(message)}"><div class="skeleton"><i></i><i></i><i></i></div></div>`;
export const notice = (text, tone = "info") =>
  `<div class="notice ${tone}" role="${tone === "error" ? "alert" : "status"}">${e(text)}</div>`;
export const date = (value) => {
  const parsed=parseDateTime(value);
  return parsed
    ? new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(parsed)
    : "—";
};
export const timezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export const duration = (seconds) =>
  !seconds
    ? "Untimed"
    : seconds < 60
      ? `${seconds} sec`
      : `${Math.round(seconds / 60)} min`;
export const points = (n) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 }).format(n ?? 0);
export const field = (label, name, type = "text", value = "", extra = "") =>
  `<label class="field"><span>${e(label)}</span><input name="${e(name)}" type="${type}" value="${e(value)}" ${extra}></label>`;
export const textarea = (label, name, value = "", extra = "") =>
  `<label class="field"><span>${e(label)}</span><textarea name="${e(name)}" ${extra}>${e(value)}</textarea></label>`;
export const select = (label, name, choices, value) =>
  `<label class="field"><span>${e(label)}</span><select name="${e(name)}">${choices
    .map((choice) => {
      const [id, label] = Array.isArray(choice) ? choice : [choice, choice];
      return `<option value="${e(id)}" ${id === value ? "selected" : ""}>${e(label)}</option>`;
    })
    .join("")}</select></label>`;
export const checkbox = (label, name, value) =>
  `<label class="check"><input type="checkbox" name="${e(name)}" ${value ? "checked" : ""}><span>${e(label)}</span></label>`;
export function message(root, text, tone = "error") {
  let node = root.querySelector("[data-message]");
  if (!node) {
    node = document.createElement("div");
    node.dataset.message = "";
    root.prepend(node);
  }
  node.innerHTML = text ? notice(text, tone) : "";
  if (tone === "error")
    node.scrollIntoView({ block: "nearest", behavior: scrollBehavior() });
}
export function bindForm(form, fn) {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.submitter;
    await busy(button, () => fn(new FormData(form)), form);
  });
}
export async function busy(
  button,
  fn,
  errorRoot = button?.closest("form") || document.querySelector("main"),
) {
  if (button?.getAttribute("aria-busy") === "true" || button?.disabled) return;
  const original = button?.innerHTML;
  if (button) {
    button.setAttribute("aria-disabled", "true");
    button.setAttribute("aria-busy", "true");
    button.classList.add("is-busy");
  }
  busyBar(1);
  try {
    return await fn();
  } catch (error) {
    if (error.reason === "SESSION_CHANGED") return;
    message(errorRoot, errorMessage(error));
    if (error.jobId) {
      const p = document.createElement("p");
      p.className = "muted";
      p.textContent = "Processing ID: " + error.jobId;
      errorRoot.querySelector("[data-message]")?.append(p);
    }
    return null;
  } finally {
    busyBar(-1);
    if (button) {
      button.removeAttribute("aria-disabled");
      button.removeAttribute("aria-busy");
      button.classList.remove("is-busy");
      if (original !== undefined) button.innerHTML = original;
    }
  }
}
let busyCount = 0;
export function busyBar(delta) {
  busyCount = Math.max(0, busyCount + delta);
  document.documentElement.toggleAttribute("data-busy", busyCount > 0);
}
export function action(root, selector, fn) {
  root
    .querySelector(selector)
    ?.addEventListener("click", (event) =>
      busy(event.currentTarget, () => fn(event), root),
    );
}
export async function dialog({
  title,
  body,
  confirm = "Continue",
  danger = false,
}) {
  const previous = document.activeElement,
    node = document.createElement("dialog");
  node.className = "dialog";
  node.innerHTML = `<form method="dialog"><div class="dialog-head"><h2>${e(title)}</h2><button class="icon-button" value="cancel" aria-label="Close">${icon("close")}</button></div><div class="dialog-body">${body}</div><div class="dialog-footer"><button class="button secondary" value="cancel">Cancel</button><button class="button ${danger ? "danger" : "primary"}" value="confirm">${e(confirm)}</button></div></form>`;
  document.body.append(node);
  node.showModal();
  return new Promise((resolve) =>
    node.addEventListener(
      "close",
      () => {
        const result =
          node.returnValue === "confirm"
            ? new FormData(node.querySelector("form"))
            : null;
        node.remove();
        previous?.focus();
        resolve(result);
      },
      { once: true },
    ),
  );
}
export function sheet({ title, body, footer = "", wide = false }) {
  const previous = document.activeElement,
    node = document.createElement("dialog");
  node.className = "dialog sheet" + (wide ? " sheet--wide" : "");
  node.innerHTML = `<div class="dialog-head"><h2>${e(title)}</h2><button type="button" class="icon-button" data-close aria-label="Close">${icon("close")}</button></div><div class="dialog-body" data-message-root>${body}</div>${footer ? `<div class="dialog-footer">${footer}</div>` : ""}`;
  document.body.append(node);
  const close = () => node.open && node.close();
  node.querySelector("[data-close]").onclick = close;
  node.addEventListener("close", () => {
    node.remove();
    previous?.focus();
  });
  node.showModal();
  return { node, close };
}
let toastHost;
// Short-lived message with an optional action such as Undo.
export function toast(
  text,
  { label, onAction, timeout = 7000, tone = "" } = {},
) {
  if (!toastHost) {
    toastHost = document.createElement("div");
    toastHost.className = "toast-host";
    toastHost.setAttribute("role", "status");
    toastHost.setAttribute("aria-live", "polite");
    document.body.append(toastHost);
  }
  const node = document.createElement("div");
  node.className = "toast " + tone;
  const span = document.createElement("span");
  span.textContent = text;
  node.append(span);
  const remove = () => node.remove();
  if (label && onAction) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "toast__action";
    b.textContent = label;
    b.onclick = async () => {
      remove();
      try {
        await onAction();
      } catch (error) {
        toast(error.message || "Could not undo.", { tone: "error" });
      }
    };
    node.append(b);
  }
  toastHost.append(node);
  setTimeout(remove, timeout);
  return remove;
}
export const confirmDialog = (title, body, confirm = "Confirm") =>
  dialog({ title, body: `<p>${e(body)}</p>`, confirm, danger: true });
export function quizCard(q, { management = false } = {}) {
  const id = q.quizId ?? q.id;
  const subjectText = String(q.subject || "Mathematics"),
    tone = [...subjectText].reduce((n, ch) => n + ch.charCodeAt(0), 0) % 5,
    art =
      [
        [/algebra/i, "x²"],
        [/geom/i, "△"],
        [/calc|deriv|integr/i, "∫"],
        [/trig/i, "sin"],
        [/stat|prob/i, "σ"],
        [/number|arith/i, "ℕ"],
        [/linear|matri/i, "⎡⎦"],
        [/logic|set/i, "∈"],
      ].find(([re]) => re.test(subjectText))?.[1] ??
      ["∑", "π", "∫", "√", "∞"][tone];
  const href = `${management ? "quiz-manage" : "quiz"}.html?id=${e(id)}`;
  return `<article class="quiz-card" data-tone="${tone}"><div class="qc-inner"><div class="qc-face qc-front"><a class="qc-tap-target" href="${href}" aria-hidden="true" tabindex="-1"></a><span class="qc-ghost" aria-hidden="true">${e(art)}</span><div class="card-top"><span class="subject">${e(q.subject || "Mathematics")}</span>${badge(management ? (q.lifecycle === "trashed" ? "Trash" : q.publishedRevisionId ? "Published" : "Draft") : q.accessMode === "approval" ? "Approval required" : "Open", q.accessMode === "approval" ? "amber" : "blue")}</div><h3><a href="${href}">${e(q.title)}</a></h3>${q.description ? `<p class="clamp">${e(q.description)}</p>` : ""}<div class="card-meta"><span>${icon("clock")}${duration(q.durationSeconds)}</span>${q.questionCount !== undefined ? `<span>${q.questionCount} problems</span>` : ""}${q.totalPoints !== undefined ? `<span>${points(q.totalPoints)} points</span>` : ""}</div><div class="card-foot"><span>${e(q.ownerDisplayName || "Teacher")}</span><div class="qc-foot-actions"><a class="text-link" href="${href}">${management ? "Manage" : "View quiz"} ${icon("arrow")}</a>${management && q.lifecycle!=="trashed" ? `<button class="qc-pdf qc-pdf-front" type="button" data-quiz-pdf="${e(id)}" aria-label="Download PDF">${icon("download")} Download PDF</button>` : ""}</div></div></div><div class="qc-face qc-back"><span class="qc-symbol">${e(art)}</span><strong>${e(q.title)}</strong><span>${q.questionCount !== undefined ? q.questionCount + " problems · " : ""}${duration(q.durationSeconds)}</span><span class="qc-go">${management ? "Manage" : "Start"} ${icon("arrow")}</span>${management && q.lifecycle!=="trashed" ? `<button class="qc-pdf" tabindex="-1" type="button" data-quiz-pdf="${e(id)}" aria-label="Download PDF">${icon("download")} Download PDF</button>` : ""}</div></div></article>`;
}
export function pagination(container, load, { auto = false } = {}) {
  let cursor = null;
  const button = document.createElement("button");
  button.className = "button secondary load-more";
  button.textContent = "Load more";
  button.hidden = true;
  container.after(button);
  let loadingMore = false;
  const more = async () => {
    if (loadingMore || button.hidden) return;
    loadingMore = true;
    try {
      await busy(button, () => load(cursor), container);
    } finally {
      loadingMore = false;
    }
  };
  button.onclick = more;
  const watcher =
    auto && "IntersectionObserver" in window
      ? new IntersectionObserver(
          (entries) => entries.some((x) => x.isIntersecting) && more(),
          { rootMargin: "600px" },
        )
      : null;
  watcher?.observe(button);
  return (next) => {
    cursor = next;
    button.hidden = !cursor;
    if (watcher && cursor) {
      watcher.unobserve(button);
      watcher.observe(button);
    }
  };
}
export function downloadBlob(data, filename, type = "application/json") {
  const blob = new Blob([data], { type }),
    url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
