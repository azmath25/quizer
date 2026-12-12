import {getSession} from "../firebase-client.js";
// Unsaved work is scoped to the signed-in account. Capture the current
// snapshot synchronously so a late debounce cannot read a different editor.
// Local autosave for unsaved editor state; cleared once the server save succeeds.
const prefix = "mathquiz.draft.";
export function drafts(key, { delay = 800 } = {}) {
  const uid = getSession().user?.uid;
  const name = uid ? prefix + encodeURIComponent(uid) + "." + key : null;
  let timer;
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
    save(getValue) {
      if (!name) return;
      clearTimeout(timer);
      let value;
      try { value = structuredClone(getValue()); } catch { return; }
      timer = setTimeout(() => {
        try {
          localStorage.setItem(
            name,
            JSON.stringify({ at: Date.now(), value }),
          );
        } catch {}
      }, delay);
    },
    clear() {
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
    onRestore(saved.value);
    node.remove();
  };
  node.querySelector("[data-discard]").onclick = () => {
    onDiscard();
    node.remove();
  };
  root.prepend(node);
}
