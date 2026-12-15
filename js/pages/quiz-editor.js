import {attachDiagramPicker,privateDiagramCopy} from "../components/preview-images.js";
import {openQuizPdf} from "../services/quiz-pdf.js";
import {announceJob,rememberJob} from "../services/job-receipts.js";
import { installEditorWorkspace } from "../components/workspace-controls.js";
import { go, onLeave, onLeaveGuard } from "../core/router.js";
import { bindAccessibleTabs } from "../components/accessibility-tabs.js";
import { readBackup, backupQuiz, backupRecord } from "../services/backup.js";
import { readLegacyDeviceQuizzes } from "../migration/legacy-device.js";
import { drafts, draftBanner } from "../services/drafts.js";
import { api, waitForJob } from "../services/api.js";
import { getSession } from "../firebase-client.js";
import { resolveAsset } from "../core.js";
import {
  planImportBatches, missingImportRecords, sourceDigest, fileDigests,
  readImportRecovery, saveImportRecovery, clearImportRecovery, recoveryMatches,
} from "../services/import-resume.js";
import { buildFinalQuizSaveRequest, changedQuizSlots, rememberSavedQuizSlots } from "./quiz-save-diff.js";
import { uploadAsset, resolveImages
} from "../services/assets.js";
import { parseLatex } from "../../shared/latex-parser.js";
import { validateQuiz, imageReferences } from "../../shared/legacy-core.js";
import {
  fromLegacyQuestion,
  validateProblem,
  DEFAULT_SETTINGS,
} from "../../shared/schema.js";
import {
  pageHead,
  linkButton,
  field,
  textarea,
  select,
  checkbox,
  bindForm,
  action,
  busy,
  message,
  e,
  empty,
  points,
  icon,
  dialog,
  toast
} from "../components/ui.js";
import {
  problemPreview,
  typeset,
  clearMath,
  displayProblem,
} from "../components/math-content.js";
export async function mount(root) {
  const quizId = new URLSearchParams(location.search).get("id");
  if (quizId) return edit(root, quizId);
  return importPage(root);
}
// One intake per account in this SPA. File objects must remain alive until seal.
const activeIntakes=new Set();
async function importPage(root) {
  const bankOnly = new URLSearchParams(location.search).has("bank");
  let backupManifest = null;
  let importPreviewOffset = 0;
  let parsed = null,
    warnings = [],
    fileName = "Imported quiz",
    sourceFile = null,
    files = new Map(),
    urls = Object.create(null),
    importState = null;
  root.innerHTML =
    `<div class="tabs workspace-subnav" role="tablist" aria-label="Creation method"><button id="create-import-tab" type="button" role="tab" aria-controls="import-panel" aria-selected="true" data-create="import">Import LaTeX / JSON</button><button id="create-blank-tab" type="button" role="tab" aria-controls="blank-panel" aria-selected="false" tabindex="-1" data-create="blank">Empty quiz</button></div>` +
    pageHead(
      bankOnly ? "Import problems to your bank" : "Create a quiz",
      bankOnly
        ? "Add problems to the bank without creating a quiz. Choose who can see them below."
        : "Import your problems, start with an empty draft, or choose from the bank.",
      (getSession().capabilities?.ai===false?"":linkButton("Import with AI", bankOnly ? "ai.html?mode=job&target=bank" : "ai.html?mode=job&target=quiz", "primary", "sparkles") +
      linkButton("Saved AI documents", "ai.html?mode=job", "secondary", "book")) +
      linkButton("Problem bank", "problems.html", "secondary", "book"),
    ) +
    `<div data-message></div><div id="blank-panel" class="panel narrow" role="tabpanel" aria-labelledby="create-blank-tab" hidden><h2>Start a new quiz</h2><form id="blank-form" class="stack">${field("Quiz title", "title", "text", "", 'required maxlength="200"')}<p class="muted small">The quiz starts as a private draft. Add problems, set the time limit and publish when ready.</p><button class="button primary">Create private draft</button></form></div><div id="import-panel" role="tabpanel" aria-labelledby="create-import-tab"><div class="tabs mobile-editor-tabs" role="tablist" aria-label="Import preview"><button type="button" role="tab" id="import-edit-tab" aria-controls="import-edit-panel" aria-selected="true" data-import-tab="edit">Import</button><button type="button" role="tab" id="import-preview-tab" aria-controls="import-preview-panel" aria-selected="false" tabindex="-1" data-import-tab="preview">Preview</button></div><div class="editor-grid" data-tab="edit"><div class="editor-panel" id="import-edit-panel" role="tabpanel" aria-labelledby="import-edit-tab"><section class="panel stack"><div class="drop-area">${icon("upload")}<h2>Upload your problem file</h2><p>Select a .tex, .quiz.json or backup .zip file and its images.</p><label class="field"><span class="sr-only">LaTeX, JSON and image files</span><input id="import-files" type="file" multiple accept=".tex,.json,.zip,image/png,image/jpeg,image/webp,image/gif"></label></div><div class="section-head"><h2>Or paste LaTeX</h2><a href="guide.html">Syntax guide ${icon("arrow")}</a></div><label class="field"><span>Source</span><textarea id="latex-source" class="source-input" spellcheck="false" placeholder="\\begin{problem}[points=2]&#10;What is $2+2$?&#10;\\answer{4}&#10;\\end{problem}"></textarea></label><div class="actions"><button class="button secondary" id="preview-source">Preview problems</button><button class="button ghost" id="load-example">Load example</button></div><div class="image-list" id="import-images"></div></section><section class="panel"><h2>Import details</h2>${bankOnly ? `<label class="field"><span>Bank visibility</span><select id="bank-visibility"><option value="private">Private (only me)</option><option value="teachers">Shared with teachers</option></select></label>` : ""}<p class="muted small">Preview first. Importing creates separate problems and image files in your Firebase workspace, plus a private quiz draft.</p><p class="muted small">Written answers without a key are marked by the teacher. LaTeX is parsed as text; external files and TeX commands are never executed.</p></section></div><aside class="panel editor-preview" id="import-preview-panel" role="tabpanel" aria-labelledby="import-preview-tab"><div class="section-head"><h2>Problem preview</h2><span class="muted small" id="preview-count"></span></div><div id="import-warnings"></div><div id="import-preview">${empty("Preview your problems", "Choose a file or paste LaTeX, then select Preview problems.")}</div><button type="button" class="button secondary load-more" id="import-more" hidden>Show more problems</button></aside></div><div class="editor-actions"><span class="save-state" id="import-status" role="status" aria-live="polite" aria-atomic="true">Nothing imported yet</span><button class="button primary" id="import-save" disabled>${bankOnly ? "Import to bank" : "Import to Firebase"}</button></div></div>`;
  const input = root.querySelector("#latex-source"),
    preview = root.querySelector("#import-preview"),
    status = root.querySelector("#import-status");
  if (bankOnly) {
    root.querySelector(".tabs[aria-label='Creation method']").hidden = true;
    root.querySelector("#blank-panel").hidden = true;
  }
  bindForm(root.querySelector("#blank-form"), async (values) => {
    const q = await api("createQuiz", { title: values.get("title") });
    go(`upload.html?id=${q.quizId}`);
  });
  bindAccessibleTabs(root,"[data-create]",b=>{
    const blank=b.dataset.create==="blank";
    root.querySelector("#blank-panel").hidden=!blank;
    root.querySelector("#import-panel").hidden=blank;
  });
  bindAccessibleTabs(root,"[data-import-tab]",b=>{
    root.querySelector("#import-panel .editor-grid").dataset.tab=b.dataset.importTab;
  });
  function clearParsed() {
    parsed = null;
    importPreviewOffset = 0;
    clearMath(preview);
    preview.innerHTML = empty("Preview your problems", "Preview the current source to continue.");
    root.querySelector("#import-more").hidden = true;
    root.querySelector("#preview-count").textContent = "";
    root.querySelector("#import-warnings").replaceChildren();
    importState = null;
    root.querySelector("#import-save").disabled = true;
    status.textContent = "Source changed — preview again";
  }
  input.oninput = clearParsed;
  function addImages() {
    root.querySelector("#import-images").innerHTML = [...files.values()]
      .map(
        (f) =>
          `<div class="image-row"><img src="${e(urls[f.name])}" alt="${e(f.name)}"><code>${e(f.name)}</code><small>${Math.round(f.size / 1024)} KB</small></div>`,
      )
      .join("");
  }
  async function parse() {
    const source = input.value;
    clearParsed();
    if (!source.trim())
      throw new Error("Choose a file or paste some problems first.");
    warnings = [];
    if (source.trimStart().startsWith("{")) {
      const raw = JSON.parse(source);
      if (raw.schemaVersion === 2 && raw.kind === "math-quiz-backup") {
        backupManifest = raw;
        parsed = backupQuiz(raw);
      } else {
        backupManifest = null;
        for (const [i, q] of (raw.questions ?? []).entries()) {
          if (
            (q.prompt?.length ?? 0) > 30000 ||
            (q.explanation?.length ?? 0) > 30000 ||
            (q.options ?? []).some((o) => (o.text?.length ?? 0) > 10000)
          )
            throw new Error(`Problem ${i + 1} exceeds the text limit.`);
        }
        parsed = validateQuiz(raw);
        for (const [alias, data] of Object.entries(parsed.assets)) {
          if (files.has(alias)) continue;
          const match = data.match(/^data:(image\/[a-z]+);base64,(.*)$/s);
          if (!match) throw new Error("Unsupported embedded image: " + alias);
          const bytes = Uint8Array.from(
              atob(match[2].replace(/\s/g, "")),
              (c) => c.charCodeAt(0),
            ),
            file = new File([bytes], alias, { type: match[1] });
          if (file.size > 4194304)
            throw new Error(`Image ${alias} exceeds 4 MB.`);
          files.set(alias, file);
          urls[alias] = URL.createObjectURL(file);
        }
      }
    } else {
      backupManifest = null;
      const result = parseLatex(source, { filename: fileName });
      parsed = result.quiz;
      warnings = result.warnings;
    }
    const references = backupManifest
      ? Object.values(backupManifest.assets).map((a) => a.path)
      : imageReferences(parsed);
    const missing = references.filter(
      (name) =>
        !files.has(name) &&
        ![...files.keys()].some((k) => k === name.split("/").at(-1)),
    );
    if (missing.length) warnings.push("Images needed: " + missing.join(", "));
    const temp = Object.fromEntries(
      [...files.keys()].map((k) => [k, "ast_preview"]),
    );
    for (const [index, q] of parsed.questions.entries()) {
      const record = backupManifest
        ? backupRecord(backupManifest, index, temp)
        : fromLegacyQuestion(q, temp);
      try {
        if (!missing.length) validateProblem(record.content, record.grading);
      } catch (error) {
        throw new Error(`Problem ${index + 1}: ${error.message}`);
      }
    }
    // Validate the entire source above, but typeset only the visible batch.
    clearMath(preview);
    preview.replaceChildren();
    importPreviewOffset = 0;
    renderImportPreview();
    root.querySelector("#preview-count").textContent =
      `${parsed.questions.length} problems · ${points(parsed.questions.reduce((s, q) => s + q.points, 0))} points`;
    root.querySelector("#import-warnings").innerHTML = warnings
      .map((w) => `<p class="notice warning">${e(w)}</p>`)
      .join("");
    root.querySelector("#import-save").disabled = !!missing.length;
    status.textContent = missing.length
      ? "Add the missing images, then preview again"
      : "Preview ready — not saved yet";
    addImages();
    importState = null;
  }
  function renderImportPreview() {
    if (!parsed) return;
    const start = importPreviewOffset;
    const batch = parsed.questions.slice(start, start + 10);
    if (!batch.length) return;
    const part = document.createElement("div");
    const temp = Object.fromEntries([...files.keys()].map(k=>[k,"ast_preview"]));
    part.innerHTML = batch
      .map((q, offset) => {
        const i = start + offset;
        const record = backupManifest
          ? backupRecord(backupManifest, i, temp)
          : fromLegacyQuestion(q, {});
        const imageMap = backupManifest
          ? Object.fromEntries(
              [
                ...Object.entries(
                  backupManifest.records[i].content.questionAssetBindings,
                ),
                ...Object.entries(
                  backupManifest.records[i].grading.solutionAssetBindings,
                ),
              ].map(([alias, id]) => [
                alias,
                urls[backupManifest.assets[id].path],
              ]),
            )
          : urls;
        return problemPreview(
          record.content,
          record.grading,
          imageMap,
          i,
          q.points,
        );
      })
      .join("");

    [...part.querySelectorAll(".preview-question")].forEach((article,index)=>{
      attachDiagramPicker(article,async(alias,file)=>{
        if(activeIntakes.has(getSession().user?.uid))throw Error("Wait for the current import to finish.");
        // Backups bind local aliases to archive paths. Plain TeX may reference
        // a path even when only its basename was picked in the file dialog.
        const record=backupManifest?.records[start+index];
        const asset=record?.content.questionAssetBindings[alias]??record?.grading.solutionAssetBindings[alias];
        const names=Object.fromEntries([...files.keys()].map(key=>[key,key]));
        const key=record?backupManifest.assets[asset]?.path:(resolveAsset(names,alias)||alias);
        if(!key)throw Error("This backup image could not be located.");
        const replacement=new File([file],key,{type:file.type,lastModified:file.lastModified});
        const shown=importPreviewOffset;
        if(urls[key])URL.revokeObjectURL(urls[key]);
        files.set(key,replacement);urls[key]=URL.createObjectURL(replacement);
        await parse();
        while(importPreviewOffset<Math.min(shown,parsed.questions.length))renderImportPreview();
        if(!root.querySelector("#import-save").disabled)status.textContent="Updated all uses of "+key+" in this import. Review before saving.";
      },text=>message(root,text,"error"));
    });
    preview.append(part);
    importPreviewOffset += batch.length;
    const more = root.querySelector("#import-more");
    more.hidden = importPreviewOffset >= parsed.questions.length;
    more.textContent = `Show more problems (${importPreviewOffset}/${parsed.questions.length})`;
    void typeset(part);
  }
  root.querySelector("#import-more").onclick = renderImportPreview;
  onLeave(() => {
    clearMath(preview);
    for (const url of Object.values(urls)) URL.revokeObjectURL(url);
  });
  root.querySelector("#import-files").onchange = (event) =>
    busy(
      event.target,
      async () => {
        for (const file of event.target.files) {
          if (file.size > 20971520)
            throw new Error("Use source files smaller than 20 MB.");
          if (/\.zip$/i.test(file.name)) {
            const backup = await readBackup(file);
            input.value = JSON.stringify(backup.manifest, null, 2);
            fileName = backup.manifest.revision.title;
            sourceFile = null;
            for (const image of backup.files) {
              files.set(image.name, image);
              urls[image.name] = URL.createObjectURL(image);
            }
          } else if (/\.(tex|json)$/i.test(file.name)) {
            sourceFile = file;
            fileName = file.name;
            input.value = await file.text();
          } else if (
            ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(
              file.type,
            )
          ) {
            if (file.size > 4194304)
              throw new Error("Images must be at most 4 MB.");
            files.set(file.name, file);
            if (urls[file.name]) URL.revokeObjectURL(urls[file.name]);
            urls[file.name] = URL.createObjectURL(file);
          } else throw new Error("Unsupported file: " + file.name);
        }
        clearParsed();
        addImages();
        if (input.value.trim()) await parse();
      },
      root,
    );
  action(root, "#preview-source", parse);
  let linkImport=null;
  const artifact=new URLSearchParams(location.search).get("artifact");
  if(artifact&&/^[a-f0-9-]{36}$/.test(artifact)){
    const key="quizer.artifact."+artifact;
    try{
      const row=JSON.parse(sessionStorage.getItem(key));
      sessionStorage.removeItem(key);
      if(row?.uid!==getSession().user.uid||Date.now()-row.at>600000||typeof row.source!=="string")throw Error();
      input.value=row.source;
      await parse();
      if(!bankOnly&&row.threadId){
        const label=document.createElement("label"),box=document.createElement("input");
        box.type="checkbox";label.append(box," Link this draft to the original chat when ready");
        root.querySelector("#import-save").before(label);
        linkImport=async jobId=>{
          if(!box.checked)return true;
          try{
            const {teacherChatHistory}=await import("../services/mimo-chat.js");
            await teacherChatHistory("draft.link",{threadId:row.threadId,importJobId:jobId});
            return true;
          }catch{return false;}
        };
      }
    }catch{status.textContent="Preview unavailable. Reopen the generated quiz in chat.";}
  }
  const aiHandoff = sessionStorage.getItem("mathquiz.aiImport");
  if (aiHandoff&&!artifact) {
    sessionStorage.removeItem("mathquiz.aiImport");
    const h = JSON.parse(aiHandoff);
    input.value = h.source;
    fileName = h.title;
    sourceFile = null;
    busy(root.querySelector("#preview-source"), parse, root);
  }
  action(root, "#load-example", async () => {
    const response = await fetch("examples/algebra.tex");
    if (!response.ok) throw new Error("Could not load the example.");
    input.value = await response.text();
    fileName = "Algebra practice";
    sourceFile = null;
    await parse();
  });
  const legacy = await readLegacyDeviceQuizzes();
  if (legacy.length) {
    const section = document.createElement("section");
    section.className = "panel";
    section.innerHTML = `<details><summary>Import from the previous version (${legacy.length} quizzes)</summary><p class="muted small">Select a quiz that belongs to you. It will become a private Firebase draft. Existing browser copies are kept.</p><label class="field"><span>Previous quiz</span><select id="legacy-select">${legacy.map((q, i) => `<option value="${i}">${e(q.title)}</option>`).join("")}</select></label><button type="button" class="button secondary" id="load-legacy">Preview selected quiz</button></details>`;
    root.querySelector(".editor-panel").append(section);
    action(section, "#load-legacy", async () => {
      const q = legacy[Number(section.querySelector("select").value)];
      input.value = JSON.stringify(q, null, 2);
      sourceFile = null;
      fileName = q.title;
      await parse();
    });
  }
  action(root, "#import-save", async () => {
    if (!parsed) throw new Error("Preview the problems before importing.");
    const actor=getSession(),uid=actor.user?.uid;
    if (!uid) throw new Error("Sign in again to import problems.");
    const checkActor=()=>{if(getSession().epoch!==actor.epoch||getSession().user?.uid!==uid)throw Error("Account changed; reopen the import to continue.");};
    if(activeIntakes.has(uid))throw Error("An import is still receiving files in this tab. Check Jobs before starting another.");
    activeIntakes.add(uid);
    const controls=[...root.querySelectorAll("#import-panel input,#import-panel select,#import-panel textarea,#import-panel button")].map(node=>[node,node.disabled]);
    for(const [node] of controls)node.disabled=true;
    const unload=e=>{e.preventDefault();e.returnValue="";};window.addEventListener("beforeunload",unload);
    try{
    const progress = (text) => {
      status.textContent = text;
    };
    const fingerprint = await sourceDigest(input.value);
    const imageDigests = await fileDigests(files);
    if (!importState) {
      const recovery = readImportRecovery(sessionStorage, uid, bankOnly);
      importState = recoveryMatches(recovery,{
        sourceFingerprint:fingerprint,itemCount:parsed.questions.length,
        imageDigests,
      }) ? {
        assets:{...recovery.assets},sourceAssetId:recovery.sourceAssetId,
        jobId:recovery.jobId,importNonce:recovery.importNonce,
        sourceFingerprint:fingerprint,imageDigests,
        itemCount:parsed.questions.length,
      } : {
        assets:{},sourceAssetId:null,jobId:null,
        importNonce:crypto.randomUUID(),sourceFingerprint:fingerprint,
        imageDigests,itemCount:parsed.questions.length,
      };
    }
    const persist = () => saveImportRecovery(sessionStorage,uid,bankOnly,importState);
    if (!persist())
      progress("Browser recovery storage is blocked — keep this tab open.");
    try {
      let importedKeys=[];
      if (importState.jobId) {
        // The private server job is the authority, never the locally cached
        // progress counter. Re-select the exact source/images after reload.
        const existing = await api("getImportCheckpoint",{jobId:importState.jobId});
        if (existing.sourceFingerprint!==fingerprint ||
            existing.itemCount!==parsed.questions.length ||
            existing.bankOnly!==bankOnly ||
            (importState.sourceAssetId &&
              existing.sourceAssetId!==importState.sourceAssetId))
          throw new Error("Saved import belongs to another source. Start a new import.");
        if (existing.status==="succeeded") {
          clearImportRecovery(sessionStorage,uid,bankOnly);
          progress("Import already completed");
          if(root.isConnected)go(bankOnly?"problems.html":`upload.html?id=${existing.result.quizId}`);
          return;
        }
        if(existing.background && ["queued","running","failed"].includes(existing.status)){
          clearImportRecovery(sessionStorage,uid,bankOnly);
          announceJob(importState.jobId,"Quiz import");
          progress("Import submitted — check Jobs for progress.");return;
        }
        if(existing.status==="cancelled"&&existing.background&&existing.sealed===false){
          importState.jobId=null;importState.importNonce=crypto.randomUUID();importState.background=true;persist();
        }else{
          if (!["running","staging"].includes(existing.status))throw new Error("This import can no longer be resumed.");
          importState.background=existing.background===true;
          importState.sourceAssetId=existing.sourceAssetId;
          importedKeys=existing.processedKeys;
        }
        progress(`Resuming import: ${importedKeys.length} of ${parsed.questions.length} saved`);
      }
      // Create the durable staging receipt as soon as the source is ready.
      // Image uploads may continue concurrently; worker execution starts only after seal.
      async function ensureIntake(){
        checkActor();if(importState.jobId)return;
        importState.jobId=(await api("createImportJob",{name:parsed.title,sourceAssetId:importState.sourceAssetId,itemCount:parsed.questions.length,bankOnly,sourceFingerprint:fingerprint,background:true},importState.importNonce)).jobId;
        importState.background=true;persist();rememberJob(importState.jobId,"Quiz import");
        progress("Intake created — uploading remaining files. Keep this tab open until submitted.");
      }
      if(importState.sourceAssetId)await ensureIntake();
      const pendingImages=[...files].filter(([alias])=>!importState.assets[alias]);
      let completedImages=0;
      // Source and image transfers have no dependency on one another.
      // Use one bounded queue (three total transfers), preserving every
      // successful receipt before starting the durable intake.
      const uploads=[];
      if (!importState.sourceAssetId) {
        const sourceText=input.value;
        const original = sourceFile && /\.tex$/i.test(sourceFile.name) &&
          (await sourceFile.text())===sourceText;
        const json=sourceText.trimStart().startsWith("{");
        const source=original ? sourceFile : new File(
          [sourceText],json?"quiz.json":"quiz.tex",
          {type:json?"application/json":"text/plain"});
        uploads.push(async()=>{
          importState.sourceAssetId=await uploadAsset(source,
            (p)=>progress(`Source: ${p.stage}`),"source");
          persist();await ensureIntake();
        });
      }
      for(const [alias,file] of pendingImages)
        uploads.push(async()=>{
          importState.assets[alias]=await uploadAsset(file,(p)=>
            progress(`Images ${completedImages}/${pendingImages.length} · ${alias}: ${p.stage} ${p.percent}%`));
          completedImages++;
          persist();
        });
      // Refill each worker as it completes rather than waiting for the
      // slowest file in each group of three. Stop taking new tasks on error,
      // but settle all active transfers before permitting a retry.
      let cursor=0,failure=null;
      const runUpload=async()=>{
        while(!failure&&cursor<uploads.length){
          const upload=uploads[cursor++];
          try{checkActor();await upload();checkActor();}catch(error){failure??=error;}
        }
      };
      await Promise.all(Array.from({length:Math.min(3,uploads.length)},runUpload));
      if(failure)throw failure;
      await ensureIntake();
      // Construct each normalized record only once. Backend SQL receipts (and
      // legacy Firestore mappings) are keyed by stable problem_i item keys.
      const records=parsed.questions.map((q,i)=>{
        const record=backupManifest
          ? backupRecord(backupManifest,i,importState.assets)
          : fromLegacyQuestion(q,importState.assets);
        record.metadata={
          title:`${parsed.title} — ${i+1}`,
          subject:parsed.subject,difficulty:parsed.difficulty,tags:[],
          bankVisibility:bankOnly
            ? root.querySelector("#bank-visibility").value : "private",
        };
        return {importItemKey:"problem_"+i,originalQuestionId:q.id,
          ...record,points:q.points};
      });
      const finish={
        jobId:importState.jobId,title:parsed.title,description:parsed.description,
        settings:{
          ...DEFAULT_SETTINGS,
          ...(backupManifest?backupManifest.revision.settings:{}),
          durationSeconds:parsed.durationMinutes*60,
          shuffleQuestions:parsed.settings.shuffleQuestions,
          shuffleOptions:parsed.settings.shuffleOptions,
          allowBack:parsed.settings.allowBack,penalty:parsed.settings.penalty,
        },
        order:parsed.questions.map((_,i)=>"problem_"+i),
      };
      if(importState.background){
        const batches=planImportBatches(records);
        for(let i=0;i<batches.length;i++){
          const records=batches[i],requestId="stage_"+(await sourceDigest(JSON.stringify({jobId:importState.jobId,i,records}))).slice(0,32);
          checkActor();await api("stageImportBatch",{jobId:importState.jobId,batchIndex:i,records},requestId);
          progress(`Input received: batch ${i+1}/${batches.length}`);
        }
        const sealId="seal_"+(await sourceDigest(JSON.stringify(finish))).slice(0,32);
        checkActor();await api("sealImportJob",finish,sealId);
        clearImportRecovery(sessionStorage,uid,bankOnly);
        announceJob(importState.jobId,"Quiz import");
        const linked=!linkImport||await linkImport(importState.jobId);
        progress(linked?"Job created. You can continue working.":"Job created. Linking failed. Ask Auto to open the quiz by title after import.");
        return;
      }
      // Existing browser-controlled imports can still be resumed.
      const remaining=missingImportRecords(records,importedKeys);
      const batches=remaining.length ? planImportBatches(remaining):[];
      let done=importedKeys.length;
      for(const chunk of batches){
        // Deterministic across lost acknowledgements and page reloads.
        const requestId="imp_"+(await sourceDigest(JSON.stringify({
          jobId:importState.jobId,records:chunk,
        }))).slice(0,32);
        const result=await api("importProblemBatch",{
          jobId:importState.jobId,records:chunk,
        },requestId);
        done=result.processed;
        progress(`Imported ${done} of ${parsed.questions.length} problems`);
      }
      // Recheck the durable server ledger before publishing a complete draft.
      const checkpoint=await api("getImportCheckpoint",{jobId:importState.jobId});
      if(checkpoint.processed!==parsed.questions.length ||
         missingImportRecords(records,checkpoint.processedKeys).length)
        throw new Error("Some items were not confirmed by the server. Retry import.");
      const q=await api("finishImportJob",finish);
      clearImportRecovery(sessionStorage,uid,bankOnly);
      progress("Saved to Firebase");
      if(root.isConnected)go(bankOnly?"problems.html":`upload.html?id=${q.quizId}`);
    } catch(error) {
      progress("Import paused — retry to continue from the last saved problem. Re-select the same files after reloading.");
      if(!root.isConnected&&getSession().epoch===actor.epoch)toast("Import paused: "+(error.message||"reopen the same files to retry"),{label:"View jobs",onAction:()=>go("activity.html#jobs")});
      throw error;
    }
    }finally{activeIntakes.delete(uid);window.removeEventListener("beforeunload",unload);for(const [node,disabled] of controls)node.disabled=disabled;}
  });
}
async function edit(root, quizId) {
  let data = await api("getQuizDraft", { quizId, includeContent:true }).catch(error=>{
    if(error.details?.reason!=="INVALID_FIELDS")throw error;
    return api("getQuizDraft",{quizId});
  }),
    draft = data.draft,
    quiz = data.quiz,
    slots = data.items.map((i) => ({ ...i })),
    order = [...draft.itemOrder],
    dirty = false,
    savingDraft = false,
    removed = new Set();
  root.innerHTML =
    `<div class="tabs workspace-subnav mobile-editor-tabs" role="tablist" aria-label="Quiz editor"><button type="button" role="tab" id="quiz-edit-tab" aria-controls="quiz-edit-panel" data-editor-tab="edit" aria-selected="true">Edit</button><button type="button" role="tab" id="quiz-preview-tab" aria-controls="quiz-preview-panel" data-editor-tab="preview" aria-selected="false" tabindex="-1">Preview</button></div>` +
    pageHead(
      "Edit quiz",
      quiz.title,
      linkButton(
        "Manage access & results",
        `quiz-manage.html?id=${quizId}`,
        "secondary",
      ),
    ) +
    `<div data-message></div><form id="quiz-form"><div class="editor-grid quiz-edit-grid" data-tab="edit"><div class="editor-panel" id="quiz-edit-panel" role="tabpanel" aria-labelledby="quiz-edit-tab"><section class="panel stack"><h2>Quiz details</h2>${field("Title", "title", "text", draft.title, 'required maxlength="200"')}${textarea("Description", "description", draft.description, 'maxlength="2000" rows="3"')}<div class="form-grid">${field("Subject", "subject", "text", draft.subject, 'maxlength="80"')}${field("Difficulty", "difficulty", "text", draft.difficulty, 'maxlength="40"')}</div></section><section class="panel stack"><h2>Test settings</h2><div class="form-grid">${field("Time limit · minutes (0 = untimed)", "minutes", "number", draft.settings.durationSeconds / 60, 'min="0" max="1440" step="any" required')}${field("Wrong-answer penalty", "penalty", "number", draft.settings.penalty, 'min="0" max="1000" step="any" required')}</div>${checkbox("Shuffle problems", "shuffleQuestions", draft.settings.shuffleQuestions)}${checkbox("Shuffle answer choices", "shuffleOptions", draft.settings.shuffleOptions)}${checkbox("Allow returning to previous problems", "allowBack", draft.settings.allowBack)}<p class="muted small">Time limits are enforced by the server. Students cannot change them.</p></section><section class="panel stack"><h2>Results release</h2>${checkbox("Enable pass / fail", "passFailEnabled", draft.settings.passFailEnabled ?? false)}${field("Passing threshold · percent", "passPercentage", "number", draft.settings.passPercentage ?? 50, 'min="0" max="100" step="0.01" required')}<p class="muted small">Optional: passing scores use a red accent; without pass/fail the score remains green. Awards are unchanged.</p><div class="form-grid">${select(
      "Scores",
      "scoreRelease",
      [
        ["immediate", "After submission"],
        ["afterClose", "After closing time"],
        ["manual", "When I release them"],
      ],
      draft.settings.scoreRelease,
    )}${select(
      "Solutions",
      "solutionRelease",
      [
        ["immediate", "After submission"],
        ["afterClose", "After closing time"],
        ["manual", "When I release them"],
        ["never", "Never"],
      ],
      draft.settings.solutionRelease,
    )}</div><p class="muted small">Written answers remain provisional until marked. Set quiz closing time in Manage → Access when using after-close release.</p></section></div><section class="panel quiz-problem-list"><div class="section-head"><h2>Problems</h2><a href="problems.html?quiz=${e(quizId)}">Add from bank ${icon("plus")}</a></div><div id="slots"></div><div class="actions">${linkButton("Create a problem", `problem-edit.html?returnTo=${encodeURIComponent("upload.html?id=" + quizId)}`, "secondary", "plus")}</div></section><aside class="panel editor-preview" id="quiz-preview-panel" role="tabpanel" aria-labelledby="quiz-preview-tab"><div class="section-head"><h2>Preview</h2><div class="actions"><button type="button" class="button secondary small" id="download-pdf">Download PDF</button><button type="button" class="button ghost small" id="refresh-preview">Refresh</button></div></div><div class="preview-tools"><span id="preview-range" role="status"></span><label>Question <select aria-label="Jump to question" id="preview-jump"></select></label></div><div id="editor-preview"></div><button type="button" class="button secondary load-more" id="more-preview" hidden>More problems</button></aside></div><div class="editor-actions"><span class="save-state" id="save-state" role="status" aria-live="polite" aria-atomic="true">Saved draft · version ${draft.version}</span><div class="actions"><button type="submit" class="button secondary" ${quiz.publishingJobId || quiz.lifecycle === "trashed" ? "disabled" : ""}>Save draft</button><button type="button" class="button primary" id="publish" ${quiz.publishingJobId || quiz.lifecycle === "trashed" ? "disabled" : ""}>Save & publish</button></div></div></form>`;
  const form = root.querySelector("#quiz-form"),
    saveState = root.querySelector("#save-state"),
    preview = root.querySelector("#editor-preview");
  installEditorWorkspace({ root, form });
  let previewOffset = 0, previewLoaded = false, previewPending = null;
  const jump=root.querySelector("#preview-jump"),range=root.querySelector("#preview-range");
  const previewCache=new Map();
  function previewControls(){
    jump.replaceChildren(...draft.itemOrder.map((_,i)=>new Option(String(i+1),String(i))));
    jump.disabled=!draft.itemOrder.length;
    range.textContent=draft.itemOrder.length+" questions";
  }
  previewControls();
  jump.onchange=async()=>{
    const index=Number(jump.value);
    if(previewPending)await previewPending.catch(()=>{});
    try{
      if(!preview.querySelector('[data-position="'+index+'"]'))await previewPage(true,index);
      const target=preview.querySelector('[data-position="'+index+'"]');
      target?.scrollIntoView({block:"nearest",inline:"nearest"});
      target?.focus({preventScroll:true});
    }catch(e){message(root,e.message,"error");}
  };
  const replacements=new Map();
  function discardReplacements(itemId){
    const entry=replacements.get(itemId);
    if(entry)for(const change of entry.files.values())URL.revokeObjectURL(change.url);
    replacements.delete(itemId);
  }
  onLeave(()=>{for(const id of replacements.keys())discardReplacements(id);});
  async function prepareReplacements(){
    for(const [id,entry] of replacements){
      if(!order.includes(id)){discardReplacements(id);continue;}
      const slot=slots.find(x=>x.itemId===id);
      if(!slot||slot.problemRevisionId!==entry.row.problemRevisionId)throw Error("The selected problem changed. Refresh your preview.");
      const assets=new Map();
      for(const [alias,change] of entry.files){
        assets.set(alias,await uploadAsset(change.file,p=>{saveState.textContent="Image · "+p.stage+" "+p.percent+"%";}));
      }
      // A private copy isolates this slot from the bank, other quizzes and
      // published attempts. The normal versioned diff commits its new ID.
      const copy=privateDiagramCopy(entry.row,assets,"Problem "+(order.indexOf(id)+1)+" · "+draft.title);
      const result=await api("createProblem",copy,entry.requestId);
      slot.problemId=result.problemId;slot.problemRevisionId=result.revisionId;
      discardReplacements(id);
      dirty=true;store.save(snapshot());
    }
  }
  const store = drafts(`quiz.${quizId}`),
    snapshot = () => ({
      fields: Object.fromEntries(
        [...form.elements]
          .filter((n) => n.name)
          .map((n) => [n.name, n.type === "checkbox" ? n.checked : n.value]),
      ),
      order,
      slots,
      removed: [...removed],
    }),
    markDirty = () => {
      dirty = true;
      saveState.textContent = "Unsaved changes (draft kept on this device)";
      store.save(snapshot);
    };
  const saved = store.read();
  if (saved)
    draftBanner(root.querySelector("[data-message]") ?? root, saved, {
      onDiscard: () => store.clear(),
      onRestore: (v) => {
        for (const [name, value] of Object.entries(v.fields)) {
          const n = form.elements[name];
          if (!n) continue;
          if (n.type === "checkbox") n.checked = value;
          else n.value = value;
        }
        order = v.order.filter((id) => v.slots.some((x) => x.itemId === id));
        slots = v.slots;
        removed = new Set(v.removed);
        markDirty();
        rows();
      },
    });
  form.addEventListener("input", markDirty);
  form.addEventListener("change", markDirty);
  const unload = (event) => {
    if (dirty || savingDraft || replacements.size) {
      event.preventDefault();
      event.returnValue = "";
    }
  };
  window.addEventListener("beforeunload", unload);
  onLeaveGuard(() => dirty || savingDraft || replacements.size>0);
  onLeave(() => window.removeEventListener("beforeunload", unload));
  function rows() {
    root.querySelector("#slots").innerHTML = order.length
      ? `<div class="bulk-bar" role="group" aria-label="Bulk points"><span class="muted small">All problems</span><input type="number" min="0.00000001" max="1000" step="any" value="1" id="bulk-points" aria-label="Points value"><button type="button" class="button secondary small" id="bulk-set">Set points</button><button type="button" class="button ghost small" id="bulk-scale">Multiply</button></div>` +
        order
          .map((itemId, index) => {
            const slot = slots.find((i) => i.itemId === itemId);
            return `<div class="slot-row" draggable="true" data-slot="${e(itemId)}"><span class="drag-handle" aria-hidden="true" title="Drag to reorder">⋮⋮</span><span class="number-tile">${index + 1}</span><div><a class="slot-title" href="problem-edit.html?id=${e(slot.problemId)}&amp;quiz=${e(quizId)}&amp;slot=${e(itemId)}">Edit problem</a><p class="slot-subtitle">${e(slot.problemId.slice(-8))} · saved revision</p></div><label class="field"><span class="sr-only">Points for problem ${index + 1}</span><input type="number" min="0.00000001" max="1000" step="any" value="${slot.points}" data-points="${e(itemId)}"></label><div class="slot-actions"><button type="button" class="icon-button" data-up="${e(itemId)}" aria-label="Move problem ${index + 1} up" ${index === 0 ? "disabled" : ""}>↑</button><button type="button" class="icon-button" data-down="${e(itemId)}" aria-label="Move problem ${index + 1} down" ${index === order.length - 1 ? "disabled" : ""}>↓</button><button type="button" class="icon-button" data-latest="${e(itemId)}" aria-label="Use latest problem revision">↻</button><button type="button" class="icon-button" data-duplicate-slot="${e(itemId)}" aria-label="Duplicate this slot">+</button><button type="button" class="icon-button" data-remove="${e(itemId)}" aria-label="Remove problem ${index + 1}">×</button></div></div>`;
          })
          .join("")
      : empty("No problems added", "Select problems from your bank.", linkButton("Open problem bank", "problems.html?quiz=" + encodeURIComponent(quizId), "primary"));
    const bulk = (fn) => {
      const v = Number(root.querySelector("#bulk-points")?.value);
      if (!(v > 0)) return;
      slots.forEach((slot) => {
        if (order.includes(slot.itemId))
          slot.points = Math.min(1000, Math.round(fn(slot.points, v) * 1e6) / 1e6);
      });
      markDirty();
      rows();
    };
    root
      .querySelector("#bulk-points")
      ?.addEventListener("input", (ev) => ev.stopPropagation());
    const setAll = root.querySelector("#bulk-set"),
      scaleAll = root.querySelector("#bulk-scale");
    if (setAll) setAll.onclick = () => bulk((_, v) => v);
    if (scaleAll) scaleAll.onclick = () => bulk((p, v) => p * v);
    const list = root.querySelector("#slots");
    let dragId = null;
    list.querySelectorAll("[data-slot]").forEach((row) => {
      row.ondragstart = (ev) => {
        if (ev.target.closest("input,button,a")) return ev.preventDefault();
        dragId = row.dataset.slot;
        row.classList.add("is-dragging");
        ev.dataTransfer.effectAllowed = "move";
      };
      row.ondragend = () => row.classList.remove("is-dragging");
      row.ondragover = (ev) => {
        if (dragId) ev.preventDefault();
      };
      row.ondrop = (ev) => {
        ev.preventDefault();
        const to = order.indexOf(row.dataset.slot),
          from = order.indexOf(dragId);
        if (from < 0 || to < 0 || from === to) return;
        order.splice(to, 0, order.splice(from, 1)[0]);
        dragId = null;
        markDirty();
        rows();
      };
    });
    root.querySelectorAll("[data-points]").forEach(
      (input) =>
        (input.oninput = () => {
          slots.find((i) => i.itemId === input.dataset.points).points = Number(
            input.value,
          );
          markDirty();
        }),
    );
    for (const direction of ["up", "down"])
      root.querySelectorAll("[data-" + direction + "]").forEach(
        (b) =>
          (b.onclick = () => {
            const index = order.indexOf(b.dataset[direction]),
              other = index + (direction === "up" ? -1 : 1);
            [order[index], order[other]] = [order[other], order[index]];
            markDirty();
            rows();
          }),
      );
    root.querySelectorAll("[data-remove]").forEach(
      (b) =>
        (b.onclick = () => {
          const id = b.dataset.remove,
            at = order.indexOf(id),
            slot = slots.find((i) => i.itemId === id),
            wasRemoved = removed.has(id);
          order = order.filter((i) => i !== id);
          if (!id.startsWith("new_")) removed.add(id);
          slots = slots.filter((i) => i.itemId !== id);
          markDirty();
          rows();
          toast("Problem removed", {
            label: "Undo",
            onAction: () => {
              if (order.includes(id)) return;
              order.splice(Math.min(at, order.length), 0, id);
              slots.push(slot);
              if (!wasRemoved) removed.delete(id);
              markDirty();
              rows();
            },
          });
        }),
    );
    root.querySelectorAll("[data-duplicate-slot]").forEach(
      (b) =>
        (b.onclick = () => {
          if (order.length >= 500) return;
          const slot = slots.find((i) => i.itemId === b.dataset.duplicateSlot),
            itemId = "new_" + crypto.randomUUID();
          slots.push({ ...slot, itemId });
          order.splice(order.indexOf(slot.itemId) + 1, 0, itemId);
          markDirty();
          rows();
        }),
    );
    root.querySelectorAll("[data-latest]").forEach(
      (b) =>
        (b.onclick = () =>
          busy(
            b,
            async () => {
              const slot = slots.find((i) => i.itemId === b.dataset.latest),
                p = await api("getProblem", { problemId: slot.problemId });
              if (p.revisionId === slot.problemRevisionId) {
                message(
                  root,
                  "This slot already uses the latest revision.",
                  "info",
                );
                return;
              }
              if (
                await dialog({
                  title: "Use latest problem revision?",
                  body: `<p>This will update this slot to revision ${p.content.revisionNumber} when you save. Published quizzes stay unchanged until you publish again.</p>`,
                  confirm: "Use latest",
                })
              ) {
                slot.problemRevisionId = p.revisionId;
                markDirty();
              }
            },
            root,
          )),
    );
  }
  function values() {
    const f = new FormData(form);
    return {
      title: f.get("title"),
      description: f.get("description"),
      subject: f.get("subject"),
      difficulty: f.get("difficulty"),
      settings: {
        durationSeconds: Math.round(Number(f.get("minutes")) * 60),
        penalty: Number(f.get("penalty")),
        shuffleQuestions: f.has("shuffleQuestions"),
        shuffleOptions: f.has("shuffleOptions"),
        allowBack: f.has("allowBack"),
        passFailEnabled: f.has("passFailEnabled"),
        passPercentage: Number(f.get("passPercentage")),
        scoreRelease: f.get("scoreRelease"),
        solutionRelease: f.get("solutionRelease"),
      },
    };
  }
  async function save() {
    if (!form.reportValidity())
      throw new Error("Check the highlighted fields.");
    saveState.textContent = "Saving…";
    try {
      let version = draft.version,
        currentOrder = [...draft.itemOrder],
        touched = false;
      const current = values();
      await prepareReplacements();
      const gone = [...removed];
      for (let i = 0; i < gone.length; i += 20) {
        const batch = gone.slice(i, i + 20);
        saveState.textContent = `Removing problems ${Math.min(i + batch.length, gone.length)}/${gone.length}…`;
        currentOrder = currentOrder.filter((id) => !batch.includes(id));
        const r = await api("saveQuizDraft", {
          quizId,
          expectedDraftVersion: version,
          removeItemIds: batch,
          itemOrder: currentOrder,
        });
        version = r.draftVersion;
        draft.version = version;
        draft.itemOrder = [...r.itemOrder];
        quiz.version = r.version;
        quiz.draftVersion = version;
        currentOrder = [...r.itemOrder];
        const removedNow = new Set(batch);
        data.items = data.items.filter((item) => !removedNow.has(item.itemId));
        slots = slots.filter((item) => !removedNow.has(item.itemId));
        batch.forEach((id) => removed.delete(id));
        touched = true;
      }
      const changed = changedQuizSlots(slots, data.items, order);
      for (let i = 0; i < changed.length; i += 20) {
        const batch = changed.slice(i, i + 20).map((slot) => ({
          ...(slot.itemId.startsWith("new_")
            ? { clientKey: slot.itemId }
            : { itemId: slot.itemId }),
          problemId: slot.problemId,
          problemRevisionId: slot.problemRevisionId,
          points: slot.points,
        }));
        saveState.textContent = `Saving problem changes ${Math.min(i + batch.length, changed.length)}/${changed.length}…`;
        const r = await api("saveQuizDraft", {
          quizId,
          expectedDraftVersion: version,
          upsertItems: batch,
        });
        version = r.draftVersion;
        draft.version = version;
        draft.itemOrder = [...r.itemOrder];
        quiz.version = r.version;
        quiz.draftVersion = version;
        for (const [client, itemId] of Object.entries(r.itemIdMap)) {
          slots.find((s) => s.itemId === client).itemId = itemId;
          order = order.map((id) => (id === client ? itemId : id));
        }
        currentOrder = [...r.itemOrder];
        // The batch is committed; advance our comparison baseline even if a
        // later batch or the final draft refresh fails.
        rememberSavedQuizSlots(data.items, changed.slice(i, i + 20));
        touched = true;
      }
      const finalRequest = buildFinalQuizSaveRequest({
        quizId, expectedDraftVersion: version, current, draft,
        order, currentOrder,
      });
      if (finalRequest) {
        const r = await api("saveQuizDraft", finalRequest);
        version = r.draftVersion;
        draft.version = version;
        draft.itemOrder = [...r.itemOrder];
        quiz.version = r.version;
        quiz.draftVersion = version;
        for (const [key, value] of Object.entries(finalRequest.patch ?? {})) {
          if (key === "settings") draft.settings = { ...draft.settings, ...value };
          else {
            draft[key] = value;
            quiz[key] = value;
          }
        }
        touched = true;
      }
      if (!touched) {
        dirty = false;
        store.clear();
        saveState.textContent = "Already saved · no changes";
        return true;
      }
      // Every save batch returned the authoritative version, order and ID map.
      // Re-reading all draftItems here costs up to 500 document reads per save.
      // Retain the acknowledged local baseline; any concurrent editor remains
      // protected by the expectedDraftVersion / expectedVersion server fences.
      if(gone.length||changed.length||finalRequest?.itemOrder){
        data.questions=null;previewCache.clear();previewControls();
      }
      const retainedIds = new Set(draft.itemOrder);
      data.items = data.items.filter((item) => retainedIds.has(item.itemId));
      data.draft = draft;
      data.quiz = quiz;
      slots = data.items.map((item) => ({ ...item }));
      order = [...draft.itemOrder];
      dirty = false;
      store.clear();
      saveState.textContent = `Draft saved · version ${draft.version}`;
      // A metadata-only save must not recreate up to 500 DOM rows.
      if (gone.length || changed.length || finalRequest?.itemOrder) {
        rows();
        if(previewLoaded)void previewPage().catch(error=>message(root,error.message));
      }
      return true;
    } catch (error) {
      saveState.textContent = "Save incomplete — retry to continue";
      throw error;
    }
  }
  function previewPage(reset = true, start=0) {
    if (previewPending) return previewPending;
    const more=root.querySelector("#more-preview");
    preview.setAttribute("aria-busy","true");more.disabled=true;
    range.textContent="Loading questions…";
    previewPending = renderPreviewPage(reset,start).then(()=>{previewLoaded=true;})
      .catch(error=>{range.textContent="Preview unavailable. Refresh to retry.";throw error;})
      .finally(()=>{previewPending=null;preview.removeAttribute("aria-busy");more.disabled=false;});
    return previewPending;
  }
  async function renderPreviewPage(reset = true,start=0) {
    if (dirty)
      message(
        root,
        "Preview shows your last saved draft. Save first to include new changes.",
        "info",
      );
    if (reset) {
      previewOffset = start;
      jump.value=String(start);
      clearMath(preview);
      preview.innerHTML = "";
    }
    const ids = draft.itemOrder.slice(previewOffset, previewOffset + 5);
    if (!ids.length) {
      range.textContent="No questions";
      root.querySelector("#more-preview").hidden=true;
      if (!previewOffset)
        preview.innerHTML = empty("Add problems to see a preview");
      return;
    }
    const local=data.questions?.slice(previewOffset,previewOffset+ids.length);
    const session=getSession().epoch,version=draft.version;
    let result;
    if(local?.length===ids.length&&local.every((row,i)=>row.itemId===ids[i]))result={items:local};
    else{
      const pending=draft.itemOrder.slice(previewOffset,previewOffset+20).filter(id=>!previewCache.has(id));
      if(ids.some(id=>!previewCache.has(id))){
        const fetched=await api("getQuizDraftItems",{quizId,itemIds:pending});
        if(!preview.isConnected||session!==getSession().epoch||draft.version!==version)return;
        const pins=new Map(data.items.map(x=>[x.itemId,x.problemRevisionId]));
        if(fetched.items.length!==pending.length||fetched.items.some(x=>!pending.includes(x.itemId)||pins.get(x.itemId)!==x.problemRevisionId))
          throw Error("The draft changed. Reopen it before continuing.");
        for(const row of fetched.items)previewCache.set(row.itemId,row);
      }
      result={items:ids.map(id=>previewCache.get(id))};
    }
    if (!preview.isConnected) return;
    // One authorized link lookup per page (batches of at most 20 IDs).
    // Aliases are local to each problem, so key the shared lookup by asset ID.
    const bindings = {};
    for (const row of result.items)
      for (const id of Object.values({...row.content.questionAssetBindings,...row.grading?.solutionAssetBindings}))
        bindings[id] = id;
    const epoch=getSession().epoch;
    const placeholder="data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="100" viewBox="0 0 400 100"><rect width="400" height="100" rx="8" fill="#e6eff5"/><text x="200" y="56" font-family="sans-serif" font-size="15" text-anchor="middle" fill="#33516a">Loading diagram…</text></svg>');
    const part = document.createElement("div");
    const rowBindings=result.items.map(row=>({...row.content.questionAssetBindings,...row.grading?.solutionAssetBindings}));
    part.innerHTML = result.items.map((row,i)=>{
      const images = Object.fromEntries(Object.keys(rowBindings[i]).map(alias=>[alias,placeholder]));
      return problemPreview(row.content,row.grading,images,previewOffset+i,row.points);
    }).join("");
    [...part.querySelectorAll(".preview-question")].forEach((article,i)=>{
      article.dataset.position=String(previewOffset+i);
      article.tabIndex=-1;
      const row=result.items[i];
      const showChanges=()=>{
        const entry=replacements.get(row.itemId);
        if(!entry)return;
        for(const img of article.querySelectorAll(".problem-image img")){
          const change=entry.files.get(img.alt.trim());
          if(change)img.src=change.url;
        }
        if(!article.querySelector("[data-undo-diagrams]")){
          const undo=document.createElement("button");
          undo.type="button";undo.className="button secondary small";undo.dataset.undoDiagrams="true";
          undo.textContent="Undo image changes";
          undo.onclick=()=>{
            discardReplacements(row.itemId);
            saveState.textContent=replacements.size?"Image changes pending":dirty?"Unsaved changes":"Image changes undone";
            void previewPage().catch(error=>message(root,error.message));
          };
          article.append(undo);
        }
      };
      attachDiagramPicker(article,(alias,file)=>{
        const slot=slots.find(x=>x.itemId===row.itemId);
        if(savingDraft||!order.includes(row.itemId)||slot?.problemRevisionId!==row.problemRevisionId)
          throw Error("Refresh the saved draft before replacing this image.");
        if(!Object.hasOwn(rowBindings[i],alias))throw Error("Image reference unavailable.");
        const entry=replacements.get(row.itemId)??{row,files:new Map()};
        const previous=entry.files.get(alias);
        if(previous)URL.revokeObjectURL(previous.url);
        entry.files.set(alias,{file,url:URL.createObjectURL(file)});
        entry.requestId=crypto.randomUUID();replacements.set(row.itemId,entry);
        saveState.textContent="Image changed · Save to keep a private copy of this problem.";
        showChanges();
      },text=>message(root,text,"error"));
      showChanges();
    });
    preview.append(part);
    previewOffset += result.items.length;
    const startIndex=Number(preview.querySelector("[data-position]")?.dataset.position||0);
    range.textContent=(startIndex+1)+"–"+previewOffset+" of "+draft.itemOrder.length;
    void typeset(part).catch(()=>{});
    // Math and text render immediately. Resolve private image links only
    // afterwards and update the existing DOM without resetting the preview.
    if(Object.keys(bindings).length){
      const current=()=>part.isConnected&&getSession().epoch===epoch;
      const loadImages=async()=>{
        try{
          const urls=await resolveImages(bindings,{kind:"quiz_draft",id:quizId});
          if(!current())return;
          let missing=false;
          [...part.querySelectorAll(".preview-question")].forEach((article,i)=>{
            const images=Object.fromEntries(Object.entries(rowBindings[i]||{}).map(([alias,id])=>[alias,urls[id]]));
            for(const img of article.querySelectorAll("img")){
              if(img.getAttribute("src")!==placeholder)continue;
              const url=resolveAsset(images,img.alt);
              if(url){img.src=url;img.removeAttribute("title");}else{img.title="Diagram unavailable";missing=true;}
            }
          });
          if(missing)throw Error("Some diagrams could not be loaded.");
        }catch(error){
          if(!current())return;
          if(!part.querySelector("[data-preview-retry]")){
            const retry=document.createElement("button");retry.type="button";retry.className="button secondary small";retry.dataset.previewRetry="true";retry.textContent="Retry missing diagrams";
            retry.onclick=()=>{retry.remove();void loadImages();};part.append(retry);
          }
        }
      };
      void loadImages();
    }
    root.querySelector("#more-preview").hidden =
      previewOffset >= draft.itemOrder.length;
  }
  async function exclusiveSave(work) {
    if (savingDraft) return;
    savingDraft = true;
    const wasInert = root.inert;
    root.inert = true;
    try { return await work(); }
    finally { root.inert = wasInert; savingDraft = false; }
  }
  bindForm(form, async () => exclusiveSave(async () => {
    await save();
    message(root, "Draft saved.", "success");
  }));
  action(root, "#publish", async () => exclusiveSave(async () => {
    await save();
    if (
      !(await dialog({
        title: "Publish quiz?",
        body: `<p>${order.length} problems · ${quiz.visibility} · ${quiz.accessMode === "approval" ? "Teacher approval required" : "Open access"}. Existing attempts keep their current revision.</p>`,
        confirm: "Publish",
      }))
    )
      return;
    const job = await api("publishQuiz", {
      quizId,
      expectedVersion: quiz.version,
      expectedDraftVersion: draft.version,
    });
    if (job.unchanged) {
      dirty = false;
      saveState.textContent = "Already published · no changes";
      message(root, "This exact draft is already published. No new job was needed.", "info");
      return;
    }
    announceJob(job.jobId,"Publication");
    saveState.textContent = "Publication job created";
    dirty = false;
    return true;
  }).then(published => { if (published === true && root.isConnected) go(`quiz-manage.html?id=${quizId}`); }));
  action(root, "#download-pdf", async () => {if(dirty||replacements.size)message(root,"PDF uses the last saved draft. Save first to include edits.","info");await openQuizPdf(quizId);});
  action(root, "#refresh-preview", () => {data.questions=null;previewCache.clear();return previewPage();});
  action(root, "#more-preview", () => previewPage(false));
  bindAccessibleTabs(root,"[data-editor-tab]",b=>{
    root.querySelector("#quiz-form .editor-grid").dataset.tab=b.dataset.editorTab;
    if(b.dataset.editorTab==="preview"&&!previewLoaded)
      void previewPage().catch(error=>message(root,error.message));
  });
  rows();
  if(window.matchMedia("(min-width: 901px)").matches)
    void previewPage().catch(error=>message(root,error.message));
  else preview.innerHTML=empty("Preview your saved draft","Open Preview or select Refresh to load the mathematics.");
}
