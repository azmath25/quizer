import {getSession} from "../firebase-client.js";
// Unsaved work is scoped to the signed-in account. Capture the current
// snapshot synchronously so a late debounce cannot read a different editor.
// Local autosave for unsaved editor state; cleared once the server save succeeds.
const prefix = "mathquiz.draft.";
export function drafts(key, { delay = 800 } = {}) {
  const uid = getSession().user?.uid;
  const name = uid ? prefix + encodeURIComponent(uid) + "." + key : null;
  let timer, pending;
  function flush() {
    clearTimeout(timer);
    if (!pending) return true;
    try {
      localStorage.setItem(name, JSON.stringify({ at: Date.now(), value: pending }));
      pending = null;
      return true;
    } catch { return false; }
  }
  const read = () => {
    try {
      if (!name) return null;
      const raw = JSON.parse(localStorage.getItem(name));
      return raw && raw.value ? raw : null;
    } catch {
      return null;
    }
  };
  return {
    read,
    flush,
    save(getValue, { immediate = false, onWrite } = {}) {
      if (!name) return false;
      clearTimeout(timer);
      pending = null;
      try { pending = structuredClone(getValue()); } catch { return false; }
      if (immediate) return flush();
      timer = setTimeout(() => {
        const ok = flush();
        onWrite?.(ok);
      }, delay);
      return true;
    },
    clear() {
      pending = null;
      clearTimeout(timer);
      try { if (name) localStorage.removeItem(name); } catch {}
    },
  };
}
export function draftBanner(root, saved, { onRestore, onDiscard }) {
  const node = document.createElement("div");
  node.className = "notice info draft-banner";
  node.setAttribute("role", "status");
  node.innerHTML = `<span>Unsaved draft from ${new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(saved.at)}.</span><span class="actions"><button type="button" class="button primary small" data-restore>Restore</button><button type="button" class="button ghost small" data-discard>Discard</button></span>`;
  node.querySelector("[data-restore]").onclick = () => {
    if (onRestore(saved.value) === false) {
      if (!node.querySelector("details")) {
        const details = document.createElement("details");
        const summary = document.createElement("summary");
        summary.textContent = "Review local copy";
        const text = document.createElement("pre");
        text.textContent = JSON.stringify(saved.value, null, 2);
        details.append(summary, text);
        node.append(details);
      }
      return;
    }
    node.remove();
  };
  node.querySelector("[data-discard]").onclick = () => {
    onDiscard();
    node.remove();
  };
  root.prepend(node);
}
