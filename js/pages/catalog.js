import { api, apiSWR } from "../services/api.js";
import {
  pageHead,
  quizCard,
  empty,
  bindForm,
  loading,
  pagination,
  message
} from "../components/ui.js";
export async function mount(root, session) {
  let view = "public";
  root.innerHTML =
    pageHead(
      "Quizzes",
      "Choose a quiz, check its details and start when you’re ready.",
    ) +
    `<div class="tabs" role="tablist" aria-label="Quiz collections"><button role="tab" aria-selected="true" data-view="public">Public quizzes</button>${session.user ? '<button role="tab" aria-selected="false" data-view="available">Available to me</button>' : ""}</div><form class="toolbar"><label class="field catalog-search"><span>Title starts with</span><input name="search" type="search" placeholder="Search quiz titles…" maxlength="200"></label><label class="field"><span>Subject</span><input name="subject" placeholder="Any subject" maxlength="80"></label><button class="button primary">Search</button></form><div data-message></div><p class="catalog-count" id="catalog-status" role="status" aria-live="polite"></p><div class="grid" id="quiz-list"></div>`;
  const list = root.querySelector("#quiz-list"),
    form = root.querySelector("form"),
    status = root.querySelector("#catalog-status");
  let filter = {},
    loadId = 0,
    loaded = 0;
  const setPage = pagination(list, load);
  async function load(cursor = null) {
    // Every collection/filter change invalidates earlier requests, including
    // pagination and errors. Keep successful cards if loading more fails.
    const stamp = cursor ? loadId : ++loadId;
    const current = () => stamp === loadId;
    if (!cursor) {
      setPage(null);
      loaded = 0;
      list.innerHTML = loading();
      status.textContent = "Loading quizzes…";
    } else {
      status.textContent = "Loading more quizzes…";
    }
    root.querySelector("[data-message]").replaceChildren();
    try {
      const action = view === "public" ? "listPublicQuizzes" : "listAvailableQuizzes";
      const params = {
        ...(view === "public" ? filter : {}),
        limit: 12,
        ...(cursor ? { cursor } : {}),
      };
      const paint = (result) => {
        if (!current()) return;
        const items = result.items ?? [];
        if (!cursor) {
          list.innerHTML = "";
          loaded = 0;
        }
        list.insertAdjacentHTML("beforeend", items.map(q => quizCard(q)).join(""));
        loaded += items.length;
        if (!loaded) {
          list.innerHTML = empty(
            view === "public" ? "No matching quizzes" : "No approved quizzes yet",
            view === "public" ? "Try another title or subject." : "Quizzes you are approved for will appear here.",
          );
        }
        status.textContent = loaded ? `${loaded} quiz${loaded === 1 ? "" : "zes"} shown` : "";
        setPage(result.nextCursor);
      };
      if (!cursor) await apiSWR(action, params, paint);
      else paint(await api(action, params));
    } catch (error) {
      if (!current() || error.reason === "SESSION_CHANGED") return;
      if (!loaded) list.innerHTML = "";
      status.textContent = loaded ? `${loaded} quizzes shown` : "Could not load quizzes.";
      message(root, error.message);
    }
  }
  bindForm(form, async (values) => {
    filter = Object.fromEntries(
      [...values.entries()].filter(([, v]) => v.trim()),
    );
    await load();
  });
  root.querySelectorAll("[data-view]").forEach(
    (button) =>
      (button.onclick = async () => {
        if (view === button.dataset.view) return;
        view = button.dataset.view;
        root
          .querySelectorAll("[data-view]")
          .forEach((b) =>
            b.setAttribute("aria-selected", String(b === button)),
          );
        form.hidden = view !== "public";
        await load();
      }),
  );
  await load();
}
