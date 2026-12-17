import { loadStars, starList, removeStar } from "../services/stars.js";
import { e, icon, message } from "./ui.js";

// Keep the profile list in sync with stars added or removed elsewhere.
export function mountStarred(host, { count, limit = Infinity } = {}) {
  let expanded = false;
  const draw = () => {
    const all = starList();
    if (count) {
      count.hidden = !all.length;
      count.textContent = String(all.length);
    }
    const items = expanded ? all : all.slice(0, limit);
    const rows = items.map((item) => `
      <li>
        <a href="${e(item.href)}">
          ${e(item.title)}${item.subject ? `<small>${e(item.subject)}</small>` : ""}
        </a>
        <button type="button" data-unstar="${e(item.ref)}" title="Remove star"
          aria-label="Remove star from ${e(item.title)}">${icon("star")}</button>
      </li>`).join("");
    host.innerHTML = rows
      ? `<ul>${rows}</ul>` + (all.length > limit
        ? `<button type="button" data-expand-stars class="qx-link" aria-expanded="${expanded}">${expanded ? "Show fewer" : "Show all " + all.length}</button>` : "")
      : '<p class="muted small">Star a problem during a quiz to save it here.</p>';
  };
  host.onclick = (event) => {
    if (event.target.closest("[data-expand-stars]")) {
      expanded = !expanded;
      draw();
      const focus = expanded ? host.querySelectorAll("li a")[limit] : host.querySelector("[data-expand-stars]");
      focus?.focus();
      return;
    }
    const button = event.target.closest("[data-unstar]");
    if (button) {
      const index = [...host.querySelectorAll("[data-unstar]")].indexOf(button);
      removeStar(button.dataset.unstar).catch((error) => message(host, error.message || "Could not remove the star."));
      const buttons = host.querySelectorAll("[data-unstar]");
      (buttons[index] || buttons[index - 1] || host).focus();
    }
  };
  document.addEventListener("stars-changed", draw);
  host.innerHTML = '<div class="skeleton"><i></i></div>';
  loadStars().then(draw).catch(() => {
    host.innerHTML = '<p class="muted small">Starred problems are temporarily unavailable.</p>';
  });
  const gone = new MutationObserver(() => {
    if (!host.isConnected) {
      document.removeEventListener("stars-changed", draw);
      gone.disconnect();
    }
  });
  gone.observe(document.body, { childList: true, subtree: true });
}
