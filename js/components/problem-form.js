import { installEditorWorkspace } from "./workspace-controls.js";
import { onLeave, onLeaveGuard } from "../core/router.js";
import { drafts, draftBanner } from "../services/drafts.js";
import { uploadAsset, resolveImages } from "../services/assets.js";
import { validateProblem, validateMetadata } from "../../shared/schema.js";
import { problemSavePayload } from "./problem-save-diff.js";
import { bindForm, message } from "./ui.js";
import { problemPreview, typeset, clearMath } from "./math-content.js";
export function blankProblem() {
  return {
    metadata: {
      title: "",
      subject: "",
      difficulty: "",
      tags: [],
      bankVisibility: "private",
    },
    content: {
      type: "open",
      answerMode: "auto",
      statementLatex: "",
      options: [],
      defaultPoints: 1,
      questionAssetBindings: {},
    },
    grading: {
      correctOptionId: null,
      acceptedAnswers: [""],
      tolerance: 0.000001,
      explanationLatex: "",
      rubricLatex: "",
      solutionAssetBindings: {},
    },
  };
}
export async function problemForm(
  root,
  { ui, initial = blankProblem(), context = null, onSave, link = null, readOnly = false },
) {
  const m = initial.metadata,
    c = initial.content,
    g = initial.grading;
  let mode =
    c.type === "choice"
      ? "choice"
      : c.answerMode === "manual"
        ? "manual"
        : "auto";
  let choices = c.options.length
      ? structuredClone(c.options)
      : [
          { id: crypto.randomUUID(), textLatex: "" },
          { id: crypto.randomUUID(), textLatex: "" },
        ],
    correct = choices.some(o=>o.id===g.correctOptionId)?g.correctOptionId:null;
  let questionBindings = { ...c.questionAssetBindings },
    solutionBindings = { ...g.solutionAssetBindings },
    images = {};

  ui.form(root,{m,c,g,mode,initial,readOnly});
  const form = root.querySelector("#problem-form");
  installEditorWorkspace({ root, form });
  let dirty = false, saving = false, uploading = false;
  function collect() {
    const f = new FormData(form);
    return {
      metadata: {
        title: f.get("title"),
        subject: f.get("subject"),
        difficulty: f.get("difficulty"),
        tags: f
          .get("tags")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        bankVisibility: f.get("bankVisibility"),
      },
      content: {
        type: mode === "choice" ? "choice" : "open",
        answerMode: mode === "manual" || (mode==="choice"&&!correct) ? "manual" : "auto",
        statementLatex: f.get("statementLatex"),
        options: mode === "choice" ? choices : [],
        defaultPoints: Number(f.get("defaultPoints")),
        questionAssetBindings: questionBindings,
      },
      grading: {
        correctOptionId: mode === "choice" ? correct : null,
        acceptedAnswers:
          mode === "auto"
            ? f
                .get("acceptedAnswers")
                .split("\n")
                .map((s) => s.trim())
                .filter(Boolean)
            : [],
        tolerance: Number(f.get("tolerance")),
        explanationLatex: f.get("explanationLatex"),
        rubricLatex: f.get("rubricLatex"),
        solutionAssetBindings: solutionBindings,
      },
    };
  }
  function preview() {
    const data = collect();
    const node = root.querySelector("#problem-preview");
    clearMath(node);
    try {node.innerHTML = problemPreview(data.content, data.grading, images);void typeset(node);}catch(error){node.innerHTML="<p class=\"notice warning\">Preview unavailable. Edit the source and retry.</p><pre>"+e(data.content.statementLatex)+"</pre>";}
  }
  let previewTimer;
  const schedulePreview=()=>{clearTimeout(previewTimer);previewTimer=setTimeout(()=>{if(root.isConnected)preview();},220);};
  onLeave(()=>clearTimeout(previewTimer));
  let store = drafts(`problem.${initial.problemId ?? "new"}`);
  let baseRevision=context?.revisionId ?? null;
  const flush=()=>store.flush();
  window.addEventListener("pagehide",flush);
  onLeave(()=>{window.removeEventListener("pagehide",flush);flush();});
  function changed() {
    if(readOnly)return;
    dirty = true;
    const state=root.querySelector("#save-state");
    state.textContent="Unsaved changes";
    const onWrite=ok=>{
      if(dirty&&!saving)state.textContent=ok?"Unsaved changes (draft kept on this device)":"Device backup unavailable. Keep this page open and save.";
    };
    if(!store.save(() => ({
        baseRevision,mode,
        choices,
        correct,
        questionBindings, solutionBindings,
        fields: Object.fromEntries(
          [...form.elements]
            .filter(
              (n) => n.name && !["file", "radio"].includes(n.type) && n.name !== "imageTarget",
            )
            .map((n) => [n.name, n.value]),
        ),
      }),{onWrite}))onWrite(false);
    schedulePreview();
  }
  function choiceRows() {
    ui.choices(root.querySelector(".choice-edit-list"),choices,correct,readOnly);
    root.querySelector("#manual-choice").checked=!correct;
    root.querySelectorAll("[data-choice]").forEach(
      (n) =>
        (n.oninput = () => {
          choices.find((o) => o.id === n.dataset.choice).textLatex = n.value;
          changed();
        }),
    );
    root.querySelectorAll("[name=correct]").forEach(
      (n) =>
        (n.onchange = () => {
          correct = n.value||null;
          changed();
        }),
    );
    root.querySelectorAll("[data-remove]").forEach(
      (n) =>
        (n.onclick = () => {
          choices = choices.filter((o) => o.id !== n.dataset.remove);
          if (!choices.some((o) => o.id === correct)) correct = null;
          choiceRows();
          changed();
        }),
    );
  }
  function modeChanged() {
    mode = form.elements.mode.value;
    root.querySelector("#choice-area").hidden = mode !== "choice";
    root.querySelector("#auto-area").hidden = mode !== "auto";
    root.querySelector("#manual-area").hidden = mode !== "manual";
    preview();
  }
  function imageRows() {
    ui.images(root.querySelector("#image-list"),[
      ...Object.entries(questionBindings).map(([name, id]) => ({
        name,
        id,
        type: "question",
      })),
      ...Object.entries(solutionBindings).map(([name, id]) => ({
        name,
        id,
        type: "solution",
      })),
    ],images,readOnly);
    root.querySelectorAll("[data-remove-image]").forEach(b=>b.onclick=()=>{const map=b.dataset.imageKind==="question"?questionBindings:solutionBindings;delete map[b.dataset.removeImage];imageRows();changed();});
    root.querySelectorAll("[data-insert]").forEach(
      (b) =>
        (b.onclick = () => {
          const input =
            form.elements[
              b.dataset.target === "question"
                ? "statementLatex"
                : "explanationLatex"
            ];
          const text = `\n\\includegraphics{${b.dataset.insert}}\n`;
          input.setRangeText(
            text,
            input.selectionStart ?? input.value.length,
            input.selectionEnd ?? input.value.length,
            "end",
          );
          input.focus();
          changed();
        }),
    );
  }
  root.querySelector("#problem-image").onchange = async (event) => {
    const file = event.target.files[0];
    if (!file || saving || uploading || readOnly) return;
    uploading = true;
    const imageTarget = form.elements.imageTarget.value;
    const status = root.querySelector("[data-image-status]");
    try {
      const otherBindings =
        imageTarget === "question"
          ? solutionBindings
          : questionBindings;
      if (Object.hasOwn(otherBindings, file.name))
        throw new Error(
          "Rename this file before uploading: that filename is already used in the other image section.",
        );
      status.textContent = "Uploading…";
      const assetId = await uploadAsset(
        file,
        (p) => (status.textContent = p.stage + " " + p.percent + "%"),
      );
      const map = await resolveImages(
        { [file.name]: assetId },
        { kind: "owned_upload", id: assetId },
      );
      images = { ...images, ...map };
      if (imageTarget === "question")
        questionBindings[file.name] = assetId;
      else solutionBindings[file.name] = assetId;
      imageRows();
      status.textContent =
        "Image uploaded. Insert its reference where needed, then save the problem.";
      changed();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      event.target.value = "";
      uploading = false;
    }
  };
  root.querySelector("#add-choice").onclick = () => {
    if (choices.length >= 12) return;
    choices.push({ id: crypto.randomUUID(), textLatex: "" });
    choiceRows();
    changed();
  };
  form.addEventListener("input", (event) => {
    if (event.target.type !== "file" && event.target.name && !["mode","imageTarget","correct"].includes(event.target.name)) changed();
  });
  form.elements.mode.onchange = () => {
    modeChanged();
    changed();
  };
  root.querySelectorAll("[data-editor-tab]").forEach(
    (b) =>
      (b.onclick = () => {
        root.querySelector(".editor-grid").dataset.tab = b.dataset.editorTab;
        root
          .querySelectorAll("[data-editor-tab]")
          .forEach((x) => x.setAttribute("aria-selected", String(x === b)));
        preview();
      }),
  );
  const beforeUnload = (event) => {
    if (dirty || saving || uploading) {
      event.preventDefault();
      event.returnValue = "";
    }
  };
  window.addEventListener("beforeunload", beforeUnload);
  onLeaveGuard(() => dirty || saving || uploading);
  onLeave(() => window.removeEventListener("beforeunload", beforeUnload));
  let savedBaseline = null;
  let persisted = Boolean(initial.problemId);
  bindForm(form, async () => {
    if (readOnly || saving) return;
    if (uploading) throw Error("Wait for the image upload to finish before saving.");
    const data = collect();
    validateMetadata(data.metadata);
    const unchanged = persisted && savedBaseline && JSON.stringify(data) === JSON.stringify(savedBaseline);
    const state = root.querySelector("#save-state");
    if (unchanged && !link?.pending) {
      dirty = false;
      store.clear();
      state.textContent = "Already saved · no changes";
      return;
    }
    const payload = problemSavePayload(data, savedBaseline, persisted);
    if (payload.content) validateProblem(data.content, data.grading);
    state.textContent = "Saving…";
    saving = true;
    const wasInert = root.inert;
    root.inert = true;
    let linking = false;
    try {
      if (!unchanged) {
        const saved = await onSave(payload);
        if (saved?.revisionId) baseRevision = saved.revisionId;
        if (!persisted && saved?.problemId) {
          store.clear();
          store = drafts("problem." + saved.problemId);
        }
        savedBaseline = structuredClone(data);
        persisted = true;
        if (saved?.revisionId) link?.queue(saved.revisionId);
      }
      dirty = false;
      store.clear();
      if (link?.pending) {
        linking = true;
        state.textContent = "Problem saved · updating quiz draft…";
        await link.sync();
      }
      state.textContent = "Saved to Firebase";
      message(form, linking ? "Problem and quiz draft saved. Publish to update the student version." : "Problem saved.", "success");
    } catch (error) {
      if (linking) {
        state.textContent = "Problem saved · draft update pending";
        throw Error("Press Save problem to retry the draft update. " + error.message);
      }
      state.textContent = "Not saved";
      throw error;
    } finally {
      root.inert = wasInert;
      saving = false;
    }
  });
  if (link?.pending)
    root.querySelector("#save-state").textContent = "Problem saved · press Save problem to retry the draft update";
  choiceRows();
  imageRows();
  modeChanged();
  savedBaseline = structuredClone(collect());
  if(context)void (async()=>{const entries=Object.entries({...questionBindings,...solutionBindings});const links=await Promise.allSettled(entries.map(async ([alias,id])=>[alias,(await resolveImages({[alias]:id},context))[alias]]));if(!root.isConnected)return;for(const row of links)if(row.status==="fulfilled"&&row.value[1]&&Object.hasOwn({...questionBindings,...solutionBindings},row.value[0]))images[row.value[0]]=row.value[1];if(links.some(row=>row.status==="rejected"))root.querySelector("[data-image-status]").textContent="Some existing images could not load. You can still edit the source or replace/remove image links.";imageRows();preview();})();
  const saved = readOnly ? null : store.read();
  if (saved)
    draftBanner(root, saved, {
      onDiscard: () => store.clear(),
      onRestore: (v) => {
        if(baseRevision && baseRevision!==v.baseRevision){
          root.querySelector("#save-state").textContent="This problem changed. Review the older draft before copying changes.";
          return false;
        }
        for (const [name, value] of Object.entries(v.fields))
          if (form.elements[name]) form.elements[name].value = value;
        choices = v.choices;
        correct = v.correct;
        if (v.questionBindings) questionBindings = {...v.questionBindings};
        if (v.solutionBindings) solutionBindings = {...v.solutionBindings};
        imageRows();
        choiceRows();
        modeChanged();
        changed();
      },
    });
  if (readOnly)
    form
      .querySelectorAll("input,select,textarea,button")
      .forEach((n) => (n.disabled = true));
  return {
    collect,
    clearDirty: () => {
      dirty = false;
    },
    destroy: () => window.removeEventListener("beforeunload", beforeUnload),
  };
}
