import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
const app=read("js/app.js");
const router=read("js/core/router.js");
const quiz=read("js/pages/quiz.js");
const scheduling=read("js/services/runner-scheduling.js");

test("opening Quizer does not fire unrelated page-data reads",()=>{
  assert.doesNotMatch(app,/const warmers\s*=/);
  assert.doesNotMatch(app,/setTimeout\(\(\) => \{\s*for\s*\(const file of Object\.keys\(warmers\)\)/);
  assert.doesNotMatch(app,/warm\("listMyAttempts"|warm\("listProblems"|warm\("listMyQuizzes"|warm\("listPublicQuizzes"/);
  assert.match(app,/await startRouter\(renderPage\)/);
  // Module preloading may still occur, without backend/API calls.
  assert.match(router,/loadModule\(file\)\.catch\(\(\) => \{\}\)/);
});

test("quiz runner warms upcoming permitted items in bounded batches",()=>{
  assert.doesNotMatch(quiz,/warmAll\(/);
  assert.match(quiz,/function warmNearby\(/);
  assert.match(quiz,/if\(warming\|\|!a\.settings\.allowBack\|\|stopped\)return/);
  assert.match(quiz,/a\.order\.slice\(index\+1\)[^;]*slice\(0,100\)/);
  assert.match(quiz,/fetchBatch\(ordered\.slice\(i,i\+20\)\)/);
  assert.match(quiz,/const ids=ordered\.slice\(i,i\+5\)/);
  assert.match(quiz,/if\(stopped\|\|getSession\(\)\.epoch!==epoch\)return/);
  assert.match(scheduling,/shouldStop\(\)/);
  assert.match(quiz,/fetchItem\(itemId\)/);
});
