import { go } from "../core/router.js";
import { api } from "../services/api.js";
import { drafts } from "../services/drafts.js";
import {action} from "../components/ui.js";
import { problemForm, blankProblem } from "../components/problem-form.js";
// The problem and the draft slot are separate writes. Persist just the
// acknowledged revision so a retry never needs to resubmit grading data.
function draftLink(quizId, slotId, problemId, currentRevision) {
  if (!quizId || !slotId || !problemId) return null;
  const store = drafts("slot." + JSON.stringify([quizId, slotId, problemId]));
  let pending = store.read()?.value;
  if (pending?.revisionId !== currentRevision) pending = null;
  return {
    get pending() { return Boolean(pending); },
    queue(revisionId) {
      pending = { revisionId, previous: pending?.previous };
      store.save(() => pending, { immediate: true });
    },
    async sync() {
      const {draft, items} = await api("getQuizDraft", {quizId});
      const slot = items.find(item => item.itemId === slotId && item.problemId === problemId);
      if (!slot) throw Error("The selected quiz problem has changed. Reopen the quiz editor.");
      if (slot.problemRevisionId !== pending.revisionId) {
        if (pending.previous && pending.previous !== slot.problemRevisionId)
          throw Error("A different revision is now in the draft. Review it in the quiz editor.");
        pending.previous = slot.problemRevisionId;
        store.save(() => pending, { immediate: true });
        await api("saveQuizDraft", {
          quizId, expectedDraftVersion: draft.version,
          upsertItems: [{itemId: slotId, problemId, problemRevisionId: pending.revisionId, points: slot.points}],
        });
      }
      pending = null;
      store.clear();
    },
  };
}
export async function mount(root, session, ui) {
  const params = new URLSearchParams(location.search);
  let problemId = params.get("id"),
    data = problemId ? await api("getProblem", { problemId }) : null,
    expectedVersion = data?.problem.version;
  const quizId=params.get("quiz"),slotId=params.get("slot");
  const own =
    !data ||
    data.problem.ownerId === session.user.uid ||
    session.capabilities.admin;
  if(!root.isConnected)return;
  ui.page(data ? data.problem.title : "New problem",quizId,own);
  action(root, "#fork", async () => {
    const copy = await api("forkProblem", {
      problemId,
      revisionId: data.revisionId,
    });
    go(`problem-edit.html?id=${copy.problemId}`);
  });
  const initial = data
    ? {
        problemId,
        revisionNumber: data.content.revisionNumber,
        metadata: {
          title: data.problem.title,
          subject: data.problem.subject,
          difficulty: data.problem.difficulty,
          tags: data.problem.tags,
          bankVisibility: data.problem.bankVisibility,
        },
        content: data.content,
        grading: data.grading,
      }
    : blankProblem();
  await problemForm(root.querySelector("#editor"), {
    ui, initial,
    link: own ? draftLink(quizId, slotId, problemId, data?.revisionId) : null,
    context: data
      ? { kind: "problem", id: problemId, revisionId: data.revisionId }
      : null,
    readOnly: !own,
    onSave: async (value) => {
      const result = await api(
        problemId ? "saveProblemRevision" : "createProblem",
        { ...value, ...(problemId ? { problemId, expectedVersion } : {}) },
      );
      problemId = result.problemId;
      expectedVersion = result.version;
      history.replaceState(null, "", `problem-edit.html?id=${problemId}`+(quizId&&slotId?"&quiz="+encodeURIComponent(quizId)+"&slot="+encodeURIComponent(slotId):""));
      if (params.get("returnTo")) {
        const banner = document.createElement("p");
        banner.className = "notice success";
        banner.textContent =
          "Problem saved. Return to the quiz editor to add it from the bank.";
        root.prepend(banner);
      }
      return result;
    },
  });
}
