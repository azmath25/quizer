import test from "node:test";
import assert from "node:assert/strict";
import {workflowPolicy} from "../src/mimo/workflow-policy.js";
import {pagePin,pageWorkflow} from "../src/mimo/extraction.js";
import {directImagePolicy} from "../src/mimo/direct-image.js";
import {turnRequest} from "../src/mimo/typed-chat.js";

test("reviewed workflow set requires both server flags and respects explicit pins",()=>{
  const base={workflowId:"legacy",version:5,costLimitUsd:0.1};
  delete process.env.QUIZER_MIMO_POLICIES;
  process.env.QUIZER_MIMO_NEXT="false";
  process.env.QUIZER_MIMO_REVIEWED="true";
  assert.deepEqual(workflowPolicy("math.solve",base),base);
  assert.equal(pagePin(3).workflowVersion,3);
  process.env.QUIZER_MIMO_NEXT="true";
  delete process.env.QUIZER_MIMO_REVIEWED;
  assert.equal(pagePin(3).workflowVersion,1);
  assert.equal(workflowPolicy("chat.route",base).version,2);
  assert.equal(directImagePolicy().version,1);
  process.env.QUIZER_MIMO_REVIEWED="true";
  for(const name of ["chat.general","chat.route","chat.memory","draft.plan","math.solve","math.hint",
    "math.proof_review","quiz.generate","quiz.audit","problem.generate","latex.check",
    "results.explain","document.discuss","image.understand","image.direct"]){
    const policy=workflowPolicy(name,base);
    assert.deepEqual(policy,{...base,workflowId:"qnext_"+name.replaceAll(".","_"),version:name==="chat.route"?3:2});
    assert.equal(turnRequest(policy,"test").definition.blocks[1].config.version,policy.version);
  }
  assert.equal(directImagePolicy().version,2);
  const pin=pagePin(3);
  assert.deepEqual(pin,{workflowId:"qnext_document_page",workflowVersion:2});
  assert.equal(workflowPolicy("math.solve",base,JSON.stringify({"math.solve":{workflowId:"override",version:7}})).version,7);
  assert.deepEqual(workflowPolicy("check.answer",base),base);
  delete process.env.QUIZER_MIMO_REVIEWED;
  assert.equal(pageWorkflow(pin),pin.workflowId);
  assert.throws(()=>pageWorkflow({...pin,workflowVersion:99}));
});
