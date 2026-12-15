import test from "node:test";
import assert from "node:assert/strict";
import {quizUsage} from "../../scripts/quiz-usage.mjs";

const call={provider_request_id:"private",project_id:"project",run_id:"run",cost_usd:"0.003154",
  input_tokens:180,cached_input_tokens:50,output_tokens:63,reasoning_tokens:12,cost_basis:"provider_reported"};
const fixture=calls=>({projectId:"project",pages:[{calls}],receipts:[
  {call:1,runId:"run",maxMicros:5000,createdAt:110,settledAt:220,result:{accepted:6}},
  {call:2,maxMicros:5000}]});

test("#103 #105 usage counts cached input once and filters other projects and overlapping pages",()=>{
  const data=fixture([call,{...call,project_id:"other"},{...call,run_id:"elsewhere"}]);
  data.pages.push({calls:[call]});
  const summary=quizUsage(data);
  assert.deepEqual(summary.totals,{modelCalls:1,unknown:0,input:180,cachedInput:50,output:63,recordedMicros:3154,reservedMicros:10000});
  assert.equal(summary.batches[0].elapsedMs,110);
  assert.deepEqual(summary.missing,[2]);
  assert.doesNotMatch(JSON.stringify(summary),/private|project|run/);
});

test("#103 missing charges, cap overruns and conflicting duplicates remain visible",()=>{
  const report=quizUsage(fixture([call,{...call,provider_request_id:"more"},{...call,provider_request_id:"new",cost_basis:"unknown"}]));
  assert.equal(report.totals.unknown,1);
  assert.deepEqual(report.aboveCap,[1]);
  assert.throws(()=>quizUsage(fixture([call,{...call,input_tokens:200}])));
  assert.throws(()=>quizUsage(fixture([{...call,cached_input_tokens:181}])));
});
