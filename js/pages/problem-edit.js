import { go } from "../core/router.js";
import { api } from "../services/api.js";
import {
  pageHead,
  linkButton,
  action,
  notice
} from "../components/ui.js";
import { problemForm, blankProblem } from "../components/problem-form.js";
export async function mount(root, session) {
  const params = new URLSearchParams(location.search);
  let problemId = params.get("id"),
    data = problemId ? await api("getProblem", { problemId }) : null,
    expectedVersion = data?.problem.version;
  const quizId=params.get("quiz"),slotId=params.get("slot");
  const own =
    !data ||
    data.problem.ownerId === session.user.uid ||
    session.capabilities.admin;
  root.innerHTML =
    pageHead(
      data ? data.problem.title : "New problem",
      "Save a reusable problem with its answer, points and images.",
      linkButton(quizId?"Return to quiz editor":"Problem bank",quizId?"upload.html?id="+encodeURIComponent(quizId):"problems.html","secondary"),
    ) +
    (!own
      ? notice(
          "This problem is shared by another teacher. Make your own copy to edit it.",
        ) +
        '<button class="button primary" id="fork">Make an editable copy</button>'
      : "") +
    '<div id="editor"></div>';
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
    initial,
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
      if(quizId&&slotId&&result.revisionId){try{const draft=await api("getQuizDraft",{quizId});const slot=draft.items.find(x=>x.itemId===slotId&&x.problemId===problemId);if(!slot)throw Error("The quiz slot changed.");if(slot.problemRevisionId!==result.revisionId)await api("saveQuizDraft",{quizId,expectedDraftVersion:draft.draft.version,upsertItems:[{itemId:slotId,problemId,problemRevisionId:result.revisionId,points:slot.points}]});}catch(error){const banner=document.createElement("p");banner.className="notice warning";banner.textContent="Problem saved, but quiz slot was not updated: "+error.message+". Return to the quiz editor and use the latest revision.";root.prepend(banner);throw Error("Problem revision saved. Quiz draft update failed; press Save problem again to retry safely. "+error.message);}}
      if(quizId&&slotId){const banner=document.createElement("p");banner.className="notice success";banner.textContent="Problem saved and quiz draft updated. Publish the draft to update the student version.";root.prepend(banner);}
      if (params.get("returnTo")) {
        const banner = document.createElement("p");
        banner.className = "notice success";
        banner.textContent =
          "Problem saved. Return to the quiz editor to add it from the bank.";
        root.prepend(banner);
      }
    },
  });
}
