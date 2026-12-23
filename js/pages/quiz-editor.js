import {questionEntry} from "../components/quiz-question-entry.js";
import {attachDiagramPicker,privateDiagramCopy,diagramSlots} from "../components/preview-images.js";
import {openQuizPdf} from "../services/quiz-pdf.js";
import {announceJob,rememberJob} from "../services/job-receipts.js";
import { installEditorWorkspace } from "../components/workspace-controls.js";
import { go, onLeave, onLeaveGuard } from "../core/router.js";
import { bindAccessibleTabs } from "../components/accessibility-tabs.js";
import { readBackup, backupQuiz, backupRecord } from "../services/backup.js";
import { readLegacyDeviceQuizzes } from "../migration/legacy-device.js";
import { drafts, draftBanner } from "../services/drafts.js";
import { api } from "../services/api.js";
import { getSession } from "../firebase-client.js";
import { resolveAsset } from "../core.js";
import {
  planImportBatches, missingImportRecords, sourceDigest, fileDigests,
  readImportRecovery, saveImportRecovery, clearImportRecovery, recoveryMatches,
} from "../services/import-resume.js";
import { slotSignature, restoreQuizChanges, buildFinalQuizSaveRequest, changedQuizSlots, rememberSavedQuizSlots } from "./quiz-save-diff.js";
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
  bindForm,
  action,
  busy,
  message,
  e,
  points,
  dialog,
  sheet,
  toast
} from "../components/ui.js";
import {
  typeset,
  clearMath,
} from "../components/math-content.js";
export async function mount(root, ui) {
  const quizId = new URLSearchParams(location.search).get("id");
  if (quizId) return edit(root, quizId, ui);
  return importPage(root, ui);
}
// One intake per account in this SPA. File objects must remain alive until seal.
const activeIntakes=new Set();
async function importPage(root, ui) {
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
  ui.create(bankOnly,getSession().capabilities?.ai!==false);
  const input = root.querySelector("#latex-source"),
    preview = root.querySelector("#import-preview"),
    status = root.querySelector("#import-status");
  if (bankOnly) {
    root.querySelector(".tabs[aria-label='Creation method']").hidden = true;
    root.querySelector("#blank-panel").hidden = true;
  }
  bindForm(root.querySelector("#blank-form"), async (values) => {
    const q = await api("createQuiz", { title: values.get("title") });
    go(`upload.html?id=${q.quizId}&entry=1`);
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
    ui.placeholder(preview,"Preview your problems","Preview the current source to continue.");
    root.querySelector("#import-more").hidden = true;
    root.querySelector("#preview-count").textContent = "";
    ui.warnings([]);
    importState = null;
    root.querySelector("#import-save").disabled = true;
    status.textContent = "Source changed — preview again";
  }
  input.oninput = clearParsed;
  function addImages() {
    ui.images([...files.values()],urls);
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
    ui.clear(preview);
    importPreviewOffset = 0;
    renderImportPreview();
    root.querySelector("#preview-count").textContent =
      `${parsed.questions.length} problems · ${points(parsed.questions.reduce((s, q) => s + q.points, 0))} points`;
    ui.warnings(warnings);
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
    ui.preview(part,batch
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
        return {content:record.content,grading:record.grading,images:imageMap,index:i,score:q.points};
      }));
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
    ui.legacy(section,legacy);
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
async function edit(root, quizId, ui) {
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
  if(!root.isConnected)return;
  ui.draft({quiz,draft,quizId});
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
      dirty=true;checkpoint();
    }
  }
  const store = drafts(`quiz.${quizId}`);
  const readFields = () => Object.fromEntries(
    [...form.elements].filter(n => n.name)
      .map(n => [n.name, n.type === "checkbox" ? n.checked : n.value])
  );
  let baselineFields = readFields();
  const baseline = () => ({
    version: draft.version,
    fields: baselineFields,
    structure: slotSignature(draft.itemOrder, data.items),
  });
  const snapshot = () => ({
    base: baseline(), fields: readFields(), order, slots, removed: [...removed],
  });
  const localWarning = "Device backup unavailable. Keep this page open and retry saving.";
  let backupFailed = false;
  function checkpoint() {
    backupFailed = !store.save(snapshot, {immediate:true});
    if (backupFailed) saveState.textContent = localWarning;
  }
  function markDirty() {
    dirty = true;
    saveState.textContent = "Unsaved changes";
    const onWrite = ok => {
      backupFailed = !ok;
      if (dirty && !savingDraft)
        saveState.textContent = ok ? "Unsaved changes (draft kept on this device)" : localWarning;
    };
    if (!store.save(snapshot, {onWrite})) onWrite(false);
  }
  const saved = store.read();
  if (saved)
    draftBanner(root.querySelector("[data-message]") ?? root, saved, {
      onDiscard: () => store.clear(),
      onRestore: v => {
        try {
          const changes = restoreQuizChanges(v, {...baseline(), fields:readFields(), structure:slotSignature(order,slots)});
          for (const [key,value] of Object.entries(changes.fields)) {
            const n = form.elements.namedItem(key);
            if (n.type === "checkbox") n.checked = value;
            else n.value = value;
          }
          if (changes.useLocal) {
            order = [...v.order];
            slots = v.slots.map(item => ({...item}));
            removed = new Set(v.removed);
          }
          rows();
          markDirty();
          checkpoint();
          saveState.textContent = backupFailed ? localWarning : "Local changes restored. Save to update the draft.";
        } catch (error) {
          saveState.textContent = error.message;
          return false;
        }
      },
    });
  // Preview navigation and bulk controls do not edit draft fields. Slot
  // handlers call markDirty only after they have updated the backing model.
  const fieldChanged = event => { if (event.target.name) markDirty(); };
  form.addEventListener("input", fieldChanged);
  form.addEventListener("change", fieldChanged);
  window.addEventListener("pagehide", store.flush);
  onLeave(() => { window.removeEventListener("pagehide", store.flush); store.flush(); });
  const unload = (event) => {
    if (dirty || savingDraft || replacements.size) {
      event.preventDefault();
      event.returnValue = "";
    }
  };
  window.addEventListener("beforeunload", unload);
  onLeaveGuard(() => dirty || savingDraft || replacements.size>0);
  onLeave(() => window.removeEventListener("beforeunload", unload));
  function moveTo(id){
    const from=order.indexOf(id);
    if(from<0)return;
    const {node,close}=sheet({title:"Move question "+(from+1),
      body:'<form id="move-question"><label class="field">New position<input type="number" name="position" min="1" max="'+order.length+'" step="1" required value="'+(from+1)+'"></label></form>',
      footer:'<button type="submit" class="button primary" form="move-question">Move</button>'});
    const move=node.querySelector("form");
    move.onsubmit=event=>{
      event.preventDefault();
      const to=Number(move.elements.position.value)-1;
      if(to!==from&&order[from]===id){
        order.splice(to,0,...order.splice(from,1));
        markDirty();rows();
        listRow(id)?.scrollIntoView({block:"nearest"});
      }
      close();
    };
    move.elements.position.focus();move.elements.position.select();
  }
  const listRow=id=>root.querySelector('[data-slot="'+CSS.escape(id)+'"]');
  const shown=new Map((data.questions||[]).map(row=>[row.itemId,row]));
  function excerpt(slot){
    const row=shown.get(slot.itemId);
    const p=listRow(slot.itemId)?.querySelector("[data-excerpt]");
    if(p&&row?.problemRevisionId===slot.problemRevisionId)
      p.textContent=row.content.statementLatex.replace(/\\includegraphics(?:\[[^\]]*\])?\{[^}]+\}/g,"[Image]").slice(0,110);
  }
  async function enterQuestion(id=null,editText=false){
    if(savingDraft||!root.isConnected)return;
    if(quiz.publishingJobId||quiz.lifecycle==="trashed")throw Error("This draft is locked.");
    if(!id&&order.length>=500)throw Error("Quiz limit reached.");
    const epoch=getSession().epoch;
    const slot=slots.find(r=>r.itemId===id);
    const number=id?order.indexOf(id)+1:order.length+1;
    const revision=slot?.problemRevisionId;
    const current=()=>root.isConnected&&epoch===getSession().epoch&&(!id||order.includes(id)&&slot.problemRevisionId===revision);
    if(id&&(!slot||!number))throw Error("Reopen the draft before editing.");
    if(id&&replacements.has(id))throw Error("Save or undo the pending diagram change first.");
    let row;
    if(editText){
      row=shown.get(id);
      if(!row||row.problemRevisionId!==revision){
        const {items}=await api("getQuizDraftItems",{quizId,itemIds:[id]});
        row=items[0];
        if(row?.itemId!==id||row.problemRevisionId!==revision)throw Error("The draft changed. Reopen it before editing.");
      }
    }
    if(!current())return;
    questionEntry({number,points:slot?.points??1,row,quizId,replace:!!id&&!editText,
      onNext:!id&&order.length<499?()=>void enterQuestion().catch(err=>message(root,err.message,"error")):null,
      commit:async candidate=>{
        if(!current()||savingDraft)throw Error("Reopen the draft before saving.");
        if(!form.checkValidity())throw Error("Check the quiz settings and points before saving.");
        await exclusiveSave(async()=>{
          const title=("Question "+number+" · "+draft.title).slice(0,200);
          const problem=await api("createProblem",{...candidate,metadata:{title,bankVisibility:"private",tags:[]}});
          if(!current())throw Error("The draft changed. Reopen it before saving.");
          const target=slot||{itemId:"new_"+crypto.randomUUID()};
          Object.assign(target,{problemId:problem.problemId,problemRevisionId:problem.revisionId,points:candidate.content.defaultPoints});
          if(!slot){slots.push(target);order.push(target.itemId);}
          markDirty();
          try{await save();}
          catch(error){
            rows();message(root,"The problem is in your unsaved draft. Retry Save draft. "+error.message,"error");
            throw Object.assign(error,{staged:true});
          }
          shown.set(target.itemId,{...target,...candidate});
          excerpt(target);
          listRow(target.itemId)?.scrollIntoView({block:"nearest"});
          toast("Question "+number+" saved");
        });
      }
    });
  }
  action(root,"#add-question",()=>enterQuestion());
  function rows() {
    ui.rows({quizId,order,slots});
    for(const slot of slots)excerpt(slot);
    for(const b of root.querySelectorAll("[data-move]"))b.onclick=()=>moveTo(b.dataset.move);
    for(const b of root.querySelectorAll("[data-text-edit],[data-replace]")){
      b.onclick=()=>busy(b,()=>enterQuestion(b.dataset.textEdit||b.dataset.replace,!!b.dataset.textEdit),root);
    }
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
    const bulkInput=root.querySelector("#bulk-points");
    if(bulkInput)bulkInput.oninput=ev=>ev.stopPropagation();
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
      if (dirty) checkpoint();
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
        checkpoint();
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
        checkpoint();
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
      baselineFields = readFields();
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
      if (dirty) checkpoint();
      saveState.textContent = backupFailed ? localWarning : "Save incomplete — retry to continue";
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
      ui.clear(preview);
    }
    const ids = draft.itemOrder.slice(previewOffset, previewOffset + 5);
    if (!ids.length) {
      range.textContent="No questions";
      root.querySelector("#more-preview").hidden=true;
      if (!previewOffset)
        ui.placeholder(preview,"Add problems to see a preview");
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
    for(const row of result.items){shown.set(row.itemId,row);excerpt(row);}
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
    const diagrams=result.items.map(row=>diagramSlots(row));
    ui.preview(part,result.items.map((row,i)=>{
      const images = Object.fromEntries(Object.keys(rowBindings[i]).map(alias=>[alias,placeholder]));
      return {content:diagrams[i].content,grading:row.grading,images,index:previewOffset+i,score:row.points};
    }));
    [...part.querySelectorAll(".preview-question")].forEach((article,i)=>{
      article.dataset.position=String(previewOffset+i);
      article.tabIndex=-1;
      const row=result.items[i];
      const showChanges=()=>{
        const entry=replacements.get(row.itemId);
        if(!entry)return;
        for(const slot of article.querySelectorAll(".diagram-slot")){
          const alias=slot.dataset.imageAlias;
          if(!entry.files.has(alias))continue;
          const img=document.createElement("img");
          img.alt=alias;img.src=entry.files.get(alias).url;
          slot.replaceWith(img);
        }
        for(const img of article.querySelectorAll(".preview-replace img")){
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
        if(!diagrams[i].aliases.has(alias)&&!Object.hasOwn(rowBindings[i],alias))throw Error("Image reference unavailable.");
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
  if(!order.length&&new URLSearchParams(location.search).get("entry")==="1")await enterQuestion();
  if(window.matchMedia("(min-width: 901px)").matches)
    void previewPage().catch(error=>message(root,error.message));
  else ui.placeholder(preview,"Preview your saved draft","Open Preview or select Refresh to load the mathematics.");
}
