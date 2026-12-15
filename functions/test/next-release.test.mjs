import test from "node:test";
import assert from "node:assert/strict";
import {workflowPolicy} from "../src/mimo/workflow-policy.js";
import {EXTRACTION_WORKFLOW,pagePin,pageWorkflow,createExtractionTransport} from "../src/mimo/extraction.js";
import {registry} from "../src/mimo/capabilities.js";
import {MIMO_CHAT_CONFIG} from "../src/mimo/teacher-chat.js";
test("new pins cover all teacher modes and internal calls, while old jobs stay pinned",async t=>{
  const old=process.env.QUIZER_MIMO_NEXT;
  t.after(()=>{if(old==null)delete process.env.QUIZER_MIMO_NEXT;else process.env.QUIZER_MIMO_NEXT=old;});
  delete process.env.QUIZER_MIMO_NEXT;
  const previous=pagePin(3);
  process.env.QUIZER_MIMO_NEXT="true";
  for(const key of [...Object.keys(registry),"chat.memory","chat.route","draft.plan","results.explain","image.direct"]){
    const policy=workflowPolicy(key,MIMO_CHAT_CONFIG,"{}");
    assert.equal(policy.workflowId,"qnext_"+key.replaceAll(".","_"));
    assert.equal(policy.version,key==="chat.route"?2:1);
    assert.equal(policy.costLimitUsd,MIMO_CHAT_CONFIG.costLimitUsd);
  }
  const pin=pagePin(3);
  assert.equal(pin.workflowVersion,1);
  assert.equal(pageWorkflow({workflowVersion:3}),EXTRACTION_WORKFLOW.id);
  assert.equal(pageWorkflow(previous),EXTRACTION_WORKFLOW.id);
  assert.throws(()=>pageWorkflow({workflowId:"from_client",workflowVersion:1}));
  delete process.env.QUIZER_MIMO_NEXT;
  assert.equal(pageWorkflow(pin),"qnext_document_page");
  const calls=[],id="aaaaaaaa-bbbb-4222-8333-aaaaaaaaaaaa";
  const transport=createExtractionTransport("a".repeat(48),async(url,opts)=>{
    calls.push([url,JSON.parse(opts.body)]);
    return Response.json({id,pages:[],status:"queued"});
  });
  await transport.startDocument({...pin,jobId:"id",artifactId:id,pageStart:1});
  await transport.start({}, "user","request",pin.workflowVersion,.15,pin.workflowId);
  assert.equal(calls[0][1].workflow_id,pin.workflowId);
  assert.match(calls[1][0],/qnext_document_page\/runs$/);
  assert.equal(calls[1][1].cost_mode,"hard");
});
