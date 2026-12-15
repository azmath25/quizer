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

test("#103 report measured hit share and savings once per request, preserve unknowns",()=>{
  const hit={...call,cache_reported:true,estimated_cache_read_savings_usd:"0.000012345"};
  const miss={...call,provider_request_id:"miss",cache_reported:true,cached_input_tokens:0};
  const unknown={...call,provider_request_id:"unknown",cache_reported:false,cached_input_tokens:0};
  const data=fixture([hit,miss,unknown]);
  data.pages.push({calls:[hit]});
  const {cache,totals}=quizUsage(data);
  assert.deepEqual(cache,{reportedCalls:2,hits:1,reportedInput:360,readTokens:50,unpricedHits:0,
    hitRate:0.5,readShare:50/360,estimatedReadSavingsUsd:"0.000012345"});
  assert.equal(totals.recordedMicros,3154*3);
  assert.equal(quizUsage(fixture([call])).cache.hitRate,null);
  assert.equal(quizUsage(fixture([{...hit,estimated_cache_read_savings_usd:null}])).cache.estimatedReadSavingsUsd,null);
  assert.throws(()=>quizUsage(fixture([hit,{...hit,estimated_cache_read_savings_usd:"0.100000000"}])));
});
