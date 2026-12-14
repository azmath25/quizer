import test from "node:test";
import assert from "node:assert/strict";
import {createMimoClient} from "../src/mimo/client.js";
import {createTeacherChat,MIMO_CHAT_CONFIG} from "../src/mimo/teacher-chat.js";
import {chatJobs} from "../src/mimo/chat-jobs.js";
import {registry} from "../src/mimo/capabilities.js";

const job="bbbbbbbb-1111-2222-3333-aaaaaaaaaaaa",rev="bbbbbbbb-1111-2222-3333-aaaaaaaaaaab";
const output="cccccccc-1111-2222-3333-aaaaaaaaaaaa";
const config={...MIMO_CHAT_CONFIG,projectKey:"test-only-fake-firebase-project-key"};
const input={uid:"teacher",requestId:"unique_request_12345",input:"x+1=2"};
const base={job_id:job,workflow_id:"quizer_teacher_turn",workflow_version:1,max_runs:1,per_run_microusd:50000,status:"queued"};
const done={...base,status:"completed",exports:{reply:{group_id:"turn",port_id:"reply",state:"ready",output_id:output,revision_id:rev}}};
const reply={schema:"mimo.output.v1",type:"text",producer:{block_id:"chat",port_id:"reply"},status:"ready",
  output_id:output,item:{group_id:"turn"},execution:{batch_id:job,task_id:rev},revision:{revision_id:rev},
  validation:{schema_valid:true},quality:{needs_review:false},data:{text:"x=1"}};
const result=(fields={})=>({state:"ready",outputs:{reply:{...reply,...fields}}});
function fake(...responses){
  const calls=[];
  const fetchImpl=async(url,opts)=>{
    calls.push({url,...opts});
    const value=responses.shift();
    if(value instanceof Error)throw value;
    return value instanceof Response?value:Response.json(value);
  };
  return {calls,fetchImpl,client:createMimoClient({...config,useTypedChat:true,fetchImpl})};
}
test("one server-pinned workflow, one capped run, no second submission after uncertain delivery",async()=>{
  const {client,calls}=fake(new Error("timeout"));
  await assert.rejects(client.start(input),{code:"MIMO_OUTCOME_UNKNOWN"});
  assert.equal(calls.length,1);
  const body=JSON.parse(calls[0].body);
  assert.equal(body.max_runs,1);
  assert.equal(body.per_run_microusd,50000);
  assert.equal(body.items[0].values.prompt,input.input);
  assert.deepEqual(body.definition.blocks[1].config,{workflow_id:config.workflowId,version:1});
  assert.match(calls[0].headers["Idempotency-Key"],/^quizer-[a-f0-9]{64}$/);
});
test("typed job scope, budget, approved output and provenance are mandatory",async()=>{
  for(const changed of [{job_id:rev},{workflow_version:2},{max_runs:2},{per_run_microusd:100000},{exports:{}}]){
    const {client,calls}=fake({...done,...changed});
    await assert.rejects(client.getRun({runId:job}),{code:"MIMO_INVALID_RESPONSE"});
    assert.equal(calls.length,1);
  }
  for(const fields of [{execution:{batch_id:output,task_id:rev}},{revision:{revision_id:job}},
    {producer:{block_id:"source"}},{output_id:rev},{quality:{needs_review:true}},
    {validation:{schema_valid:false}},{data:{text:" "}}]){
    const {client}=fake(done,result(fields));
    await assert.rejects(client.getRun({runId:job}),{code:"MIMO_INVALID_RESPONSE"});
  }
});
test("review, uncertain outcomes and cancellation never issue a new run",async()=>{
  const {client,calls}=fake({...base,status:"review"},{...base,status:"attention"},{...base,status:"cancelled"});
  for(let i=0;i<2;i++)assert.equal((await client.getRun({runId:job})).status,"waiting_for_review");
  assert.equal((await client.cancelRun({runId:job})).status,"cancelled");
  assert.deepEqual(calls.map(x=>x.method),["GET","GET","POST"]);
  assert.ok(calls[2].url.endsWith("/v2/jobs/"+job+"/cancel"));
});
test("teacher submission, duplicate, ownership, completion racing stop and saved reply",async t=>{
  const old=process.env.QUIZER_MIMO_TYPED_CHAT;
  t.after(()=>{if(old===undefined)delete process.env.QUIZER_MIMO_TYPED_CHAT;else process.env.QUIZER_MIMO_TYPED_CHAT=old;});
  process.env.QUIZER_MIMO_TYPED_CHAT="true";
  const {calls,fetchImpl}=fake(base,new Response(null,{status:409}),done,result());
  const rows=new Map([["roles/teacher",{role:"teacher"}]]),saved=[];
  const db={doc:path=>({path,get:async()=>({exists:rows.has(path),data:()=>rows.get(path)}),
    update:async value=>rows.set(path,{...rows.get(path),...value})}),
    runTransaction:async fn=>fn({get:d=>d.get(),set:(d,v)=>rows.set(d.path,v),create:(d,v)=>rows.set(d.path,v)})};
  const deps={db,projectKey:config.projectKey,fetchImpl};
  const jobs=chatJobs({...deps,store:()=>({saveTurn:async v=>saved.push(v)}),fail:code=>{throw Error(code);}});
  const send=()=>createTeacherChat(deps)({auth:{uid:input.uid,token:{email_verified:true}},
    data:{requestId:input.requestId,message:input.input}},registry["math.solve"]);
  const turn={uid:input.uid,requestId:input.requestId,message:input.input,capability:"math.solve"};
  const started=await jobs.start(turn,send);
  assert.deepEqual(await jobs.start(turn,send),started);
  await assert.rejects(jobs.read("other",input.requestId),/JOB_NOT_FOUND/);
  assert.equal(calls.length,1);
  delete process.env.QUIZER_MIMO_TYPED_CHAT;
  const completed=await jobs.read(input.uid,input.requestId,true);
  assert.equal(completed.result.outputs[0].value,"x=1");
  assert.equal(saved.length,1);
  assert.equal(saved[0].threadId,started.threadId);
  assert.deepEqual(calls.map(x=>x.url.replace(config.origin,"")),[
    "/v2/jobs","/v2/jobs/"+job+"/cancel","/v2/jobs/"+job,"/v2/jobs/"+job+"/revisions/"+rev]);
});
