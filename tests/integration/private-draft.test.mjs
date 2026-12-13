import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { initializeApp } from "../../functions/node_modules/firebase-admin/lib/esm/app/index.js";
import {
  getFirestore,
  Timestamp,
} from "../../functions/node_modules/firebase-admin/lib/esm/firestore/index.js";
import { getAuth } from "../../functions/node_modules/firebase-admin/lib/esm/auth/index.js";
import { dispatch } from "../../functions/src/router.js";
import { runJob } from "../../functions/src/jobs/worker.js";
assert(process.env.FIRESTORE_EMULATOR_HOST);
initializeApp({
  projectId: "demo-mathquiz-v2",
  storageBucket: "demo-mathquiz-v2.appspot.com",
});
const db = getFirestore(),
  uid = "draft_teacher",
  actor = {
    uid,
    token: {
      email: "draft@example.test",
      email_verified: true,
      name: "Bulk teacher",
    },
  };
const call = async (action, data = {}, requestId = randomUUID()) =>
  (await dispatch(db, actor, { apiVersion: 2, action, requestId, ...data }))
    .data;
import {createHash} from "node:crypto";
import {getStorage} from "../../functions/node_modules/firebase-admin/lib/esm/storage/index.js";
import {advanceDraft} from "../../functions/src/mimo/private-draft.js";
import {createBackgroundImportWorker} from "../../functions/src/prod1/background-import-worker.js";

test("a saved extraction becomes one editable private quiz across worker restarts",async()=>{
  assert(process.env.FIREBASE_AUTH_EMULATOR_HOST && process.env.FIREBASE_STORAGE_EMULATOR_HOST);
  await getAuth().createUser({uid,email:actor.token.email,emailVerified:true});
  await db.doc("roles/"+uid).set({role:"teacher",accountStatus:"active",version:1,updatedAt:Timestamp.now()});
  await call("getSessionInfo");
  const jobId="a".repeat(64);
  const job={jobId,uid,target:"quiz",state:"ready_review",autoDraft:true,fileName:"Algebra.pdf",pages:[{number:1,state:"completed"}]};
  const source={document_id:randomUUID(),source_artifact_id:randomUUID(),page_artifact_id:null,page_count:1,page_number:1,sha256:"b".repeat(64)};
  const page={schema:"mimo.extracted_page.v1",quality_status:"pass",source,questions:[
    {printed_number:"1",statement_latex:"Solve $2x=4$.",question_type:"short_answer",options:[],answer:"2",
      has_figure:false,figure_description:null,diagram_requires_reconstruction:false,
      continuation:"complete",review_required:false,review_reasons:[],uncertain_spans:[]}
  ]};
  await db.doc("mimoBatchPages/"+createHash("sha256").update(jobId+":1").digest("hex")).set({uid,jobId,page});
  const invoke=(auth,request)=>dispatch(db,auth,request);
  const deps={db,storage:getStorage().bucket(),account:id=>getAuth().getUser(id),dispatch:invoke};
  assert.equal((await advanceDraft(job,deps)).draftStatus,"source");
  const assets=await db.collection("assets").where("ownerId","==",uid).get();
  assert.equal(assets.size,1);
  assert(await runJob(db,assets.docs[0].data().jobId));
  const saving=await advanceDraft(job,deps);
  assert.equal(saving.draftStatus,"saving");
  assert.deepEqual(await advanceDraft(job,deps),saving);
  Object.assign(job,saving);
  const worker=createBackgroundImportWorker({db,authFor:async()=>actor,importBatch:invoke,finishImport:invoke});
  assert.equal((await worker.runJob(job.importJobId)).status,"succeeded");
  const ready=await advanceDraft(job,deps);
  assert.equal(ready.draftStatus,"ready");
  const doc=(await db.doc("quizzes/"+ready.quizId).get()).data();
  assert.equal(doc.ownerId,uid);
  assert.ok(!doc.publishedRevisionId);
  const draft=await call("getQuizDraft",{quizId:ready.quizId});
  assert.equal(draft.draft.itemOrder.length,1);
  assert.deepEqual(await advanceDraft(job,deps),ready);
  assert.equal((await db.collection("quizzes").where("ownerId","==",uid).get()).size,1);
});
