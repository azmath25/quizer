import test from "node:test";
import assert from "node:assert/strict";
import {createAiHub} from "../src/mimo/ai-hub.js";
import {explainResult} from "../src/mimo/results-explain.js";
import {assembleQuiz} from "../src/mimo/saved-quiz.js";
import {quizArtifact} from "../../shared/quiz-artifact.js";
import {latexDiagnostics} from "../../shared/latex-quality.js";
import {convertPages} from "../src/mimo/private-draft.js";
import {makeQuizPdfSource} from "../src/mimo/quiz-pdf-source.js";

const uid="teacherA",auth={uid,token:{email_verified:true}},requestId="request_unified_1234567";
const runId="11111111-1111-4111-8111-111111111111";
const sample=String.raw`\quiztitle{Numbers}
\begin{problem}What is $1+1$?\answer{2}\end{problem}`;
const request={schema:"quizer.ai.request.v1",request_id:requestId,thread_id:null,capability:"quiz.generate",
  inputs:[{name:"message",type:"text",value:"Generate a quiz"},{name:"problem",type:"latex",value:"$1+1$"}]};
function setup(role="teacher"){
  const docs=new Map([["roles/"+uid,{role}],["roles/other",{role}],["attempts/att",{studentId:uid,status:"submitted"}]]);
  const calls=[],saved=[];
  const get=async({path})=>({exists:docs.has(path),data:()=>docs.get(path)});
  const set=(r,v)=>docs.set(r.path,v);
  const db={doc:path=>({path,get:()=>get({path}),update:async v=>docs.set(path,{...docs.get(path),...v})}),
    runTransaction:async f=>f({get,set,create:set,update:(r,v)=>r.update(v)})};
  const fetchImpl=async(url,opts)=>{
    calls.push([url,opts]);
    const status=url.endsWith("/cancel")?"cancelled":opts.method==="GET"||!JSON.parse(opts.body).background?"completed":"queued";
    return new Response(JSON.stringify({id:runId,status,output:{exports:{reply:sample}}}),{headers:{"Content-Type":"application/json"}});
  };
  const deps={db,projectKey:"test-only-placeholder-project-key",fetchImpl,memoryStore:{getThread:async()=>({messages:saved.map(t=>({role:"assistant",requestId:t.requestId,content:t.reply}))}),saveTurn:async turn=>saved.push(turn)}};
  const hub=createAiHub(deps);
  return {docs,calls,saved,hub,deps};
}

test("typed message binds only the approved workflow and persists a single reply across reloads",async()=>{
  const {hub,calls,saved}=setup();
  const result=await hub({auth,data:request});
  assert.equal(result.status,"running");
  assert.deepEqual(await hub({auth,data:request}),result);
  await assert.rejects(hub({auth,data:{...request,inputs:[request.inputs[0],{...request.inputs[1],value:"$2+2$"}]}}),{code:"REQUEST_ID_CONFLICT"});
  assert.equal(calls.length,1);
  const body=JSON.parse(calls[0][1].body);
  assert.equal(body.version,1);assert.equal(body.background,true);
  assert.match(JSON.parse(body.input).authorized_context,/Quizer TeX/);
  assert.equal(body.cost_mode,"hard");
  const data={action:"chat.status",requestId};
  await assert.rejects(hub({auth:{...auth,uid:"other"},data}),{code:"JOB_NOT_FOUND"});
  const reply=await hub({auth,data});
  assert.equal(reply.result.outputs[1].type,"quiz_draft");
  assert.equal(reply.result.outputs[1].value.count,1);
  assert.equal(saved[0].threadId,result.threadId);
  assert.equal(saved[0].capability,request.capability);
  assert.equal((await hub({auth,data})).status,"completed");
  assert.equal(saved.length,1);assert.equal(calls.length,2);
});

test("invalid bindings, unsupported inputs and disabled roles never start provider work",async()=>{
  const {hub,calls,docs}=setup();
  for(const change of [{capability:"figure.generate"},{capability:"results.explain"},{workflowId:"custom"},
    {capability:"image.understand"},{inputs:[...request.inputs,request.inputs[0]]},{revision_of:requestId},{request_id:"short"}])
    await assert.rejects(hub({auth,data:{...request,...change}}));
  docs.get("roles/"+uid).aiEnabled=false;
  await assert.rejects(hub({auth,data:request}),{code:"ROLE_REQUIRED"});
  assert.equal(calls.length,0);
});
test("stop uses the owned run and never saves a cancelled answer",async()=>{
  const {hub,calls,saved}=setup();
  await hub({auth,data:request});
  const data={action:"chat.cancel",requestId};
  await assert.rejects(hub({auth,data:{...data,runId}}));
  const result=await hub({auth,data});
  assert.equal(result.status,"cancelled");
  assert.ok(calls[1][0].endsWith("/"+runId+"/cancel"));
  assert.equal(saved.length,0);
});
test("student explanations require ownership, independent release decisions and a fixed prompt",async()=>{
  const {deps,calls,docs}=setup("student");
  const attempt={status:"submitted",order:["i"],gradeState:"final",totals:{score:2,possible:3}};
  const item={itemId:"i",statementLatex:"2+2?",solution:{explanationLatex:"four",rubricLatex:"SECRET_RUBRIC"}};
  deps.dispatch=async()=>({data:{attempt,items:[item]}});
  const data={requestId,attemptId:"att",action:"results.explain"};
  const send=extra=>explainResult({auth,data:{...data,...extra}},deps);
  await assert.rejects(send());await assert.rejects(send({offset:0}));
  attempt.scoreVisible=true;
  await assert.rejects(send({message:"invent a prompt"}));
  await assert.rejects(send({offset:0}));
  docs.get("attempts/att").studentId="another";
  await assert.rejects(send());assert.equal(calls.length,0);
  docs.get("attempts/att").studentId=uid;
  await send();assert.doesNotMatch(calls[0][1].body,/four|SECRET_RUBRIC/);
  attempt.solutionsVisible=true;
  await send({offset:0,requestId:requestId+"b"});
  assert.match(calls[1][1].body,/four/);assert.doesNotMatch(calls[1][1].body,/SECRET_RUBRIC/);
});

test("malformed LaTeX and unsafe quiz outputs never become importable",async()=>{
  assert.equal(quizArtifact(sample)?.count,1);
  assert.equal(quizArtifact(sample.replace("1+1$","1+1")),null);
  assert.equal(quizArtifact(sample.replace("1+1","\\input{file}")),null);
  assert.deepEqual(latexDiagnostics(String.raw`$\frac{1}{2}$, \(x\), \$5`),[]);
  assert.ok(latexDiagnostics(String.raw`\begin{align}x\end{cases}`).length);
  await assert.rejects(convertPages([{page:{questions:[{continuation:"continues_next_page"}]}}],"Test",()=>{}));
});

test("PDF assembly pins draft version, excludes grading and deduplicates diagrams",async()=>{
  const raw=Buffer.from([137,80,78,71,13,10,26,10]);
  let reads=0,version=2;
  const content={statementLatex:String.raw`$x$ \includegraphics{a.png}`,questionAssetBindings:{"a.png":"ast_one"}};
  const request={quizId:"q",draftVersion:2};
  const deps={dispatch:async(_,req)=>({data:{draft:{version:req.includeContent?2:version,itemOrder:["i","j"]},
    questions:["i","j"].map(itemId=>({itemId,content,grading:{explanationLatex:"HIDDEN"}}))}}),
    db:{doc:x=>x,getAll:async()=>[{data:()=>({kind:"image",status:"ready",sizeBytes:raw.length,contentType:"image/png",generation:"1",storagePath:"images/1"})}]},
    bucket:()=>({file:()=>({download:async()=>{reads++;return [raw];}})})};
  const doc=makeQuizPdfSource(await assembleQuiz(request,deps));
  assert.doesNotMatch(doc.source,/HIDDEN/);
  assert.equal(reads,1);assert.equal(Object.keys(doc.images).length,1);
  version=3;await assert.rejects(assembleQuiz(request,deps));
  await assert.rejects(assembleQuiz({...request,title:"override"},deps));
});

test("selected quiz sources come from the owner thread in selection order and survive edits",async()=>{
  const {hub,deps,calls}=setup();
  const a="a".repeat(24),b="b".repeat(24);
  const refs=[{role:"user",request_id:b},{role:"assistant",request_id:a}];
  const rows=[{requestId:a,role:"user",content:"private unrelated question"},
    {requestId:a,role:"assistant",content:sample},{requestId:b,role:"user",content:"Find x from x+5=7."}];
  deps.memoryStore.getThread=async(owner,id)=>{
    assert.equal(owner,uid);assert.equal(id,runId);
    return {thread:{memorySummary:"Unrelated summary"},messages:rows};
  };
  const questions={name:"questions",type:"chat_messages",refs};
  const teacher="Suallar yaponca, həllər Azərbaycan dilində olsun.";
  const data={...request,thread_id:runId,inputs:[{...request.inputs[0],value:teacher},questions]};
  await hub({auth,data});
  const input=JSON.parse(JSON.parse(calls[0][1].body).input);
  assert.deepEqual(input.recent_history,[]);
  assert.equal(input.message,teacher);
  assert.match(input.authorized_context,/explicit language choice requests translation/);
  assert.doesNotMatch(input.authorized_context,/in their original language/);
  assert.ok(input.authorized_context.endsWith("Find x from x+5=7.\n---\n"+sample));
  assert.doesNotMatch(input.authorized_context,/unrelated/i);
  await assert.rejects(hub({auth,data:{...data,inputs:[data.inputs[0],{...questions,refs:[...refs].reverse()}]}}),{code:"REQUEST_ID_CONFLICT"});
  const edit={...data,request_id:"edit_"+requestId,revision_of:requestId,
    inputs:[{name:"message",type:"text",value:"Change only the last answer to a fraction."}]};
  await assert.rejects(hub({auth,data:{...data,request_id:"busy_"+requestId}}),{code:"CHAT_BUSY"});
  assert.equal((await hub({auth,data:{action:"chat.status",requestId}})).status,"completed");
  rows.push({requestId,role:"user",content:teacher});
  await hub({auth,data:edit});
  assert.equal(JSON.parse(JSON.parse(calls[2][1].body).input).authorized_context,input.authorized_context);
  for(const change of [{thread_id:null},{capability:"math.solve"},
    {inputs:[request.inputs[0],{...questions,refs:[refs[0],refs[0]]}]},
    {inputs:[request.inputs[0],{...questions,refs:[{role:"user",request_id:"c".repeat(24)}]}]},
    {inputs:[request.inputs[0],{...questions,refs:[{...refs[0],content:"forged question"}]}]}])
    await assert.rejects(hub({auth,data:{...data,...change}}),{code:"INVALID_FIELDS"});
  rows[2].content="Q".repeat(9050);
  await assert.rejects(hub({auth,data}),{code:"INVALID_FIELDS"});
  assert.deepEqual(calls.map(([,opts])=>opts.method),["POST","GET","POST"]);
});

for(const transport of ["injected","runtime","network failure"]){
test("direct image chat verifies the asset and sends only once with "+transport+" fetch",async t=>{
  const old=process.env.QUIZER_MIMO_POLICIES;
  t.after(()=>{if(old===undefined)delete process.env.QUIZER_MIMO_POLICIES;else process.env.QUIZER_MIMO_POLICIES=old;});
  const {deps,docs,saved,calls}=setup();
  const bytes=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=","base64");
  const sha256=(await import("node:crypto")).createHash("sha256").update(bytes).digest("hex");
  const asset={ownerId:uid,kind:"image",status:"ready",contentType:"image/png",generation:"12",sha256,
    storagePath:"assets/"+uid+"/img/image.png",sizeBytes:bytes.length};
  docs.set("assets/img",asset);
  let uploads=0;
  const storage=()=>({file:(path,opts)=>{
    assert.equal(path,asset.storagePath);assert.equal(opts.generation,"12");return {download:async()=>[bytes]};
  }});
  const fetchImage=async(url,opts)=>{
    if(!url.endsWith("/integrations/artifacts"))return deps.fetchImpl(url,opts);
    uploads++;
    if(transport==="network failure")throw new TypeError("Connection lost");
    assert.deepEqual(Buffer.from(await opts.body.get("file").arrayBuffer()),bytes);
    return Response.json({id:runId,checksum_sha256:sha256});
  };
  if(transport!=="injected")t.mock.method(globalThis,"fetch",fetchImage);
  const handler=createAiHub({db:deps.db,projectKey:deps.projectKey,memoryStore:deps.memoryStore,storage,
    ...(transport==="injected"?{fetchImpl:fetchImage}:{})});
  const data={...request,capability:"image.understand",inputs:[{name:"message",type:"text",value:"What is drawn?"},
    {name:"diagram",type:"image",asset_id:"img",job_id:null}]};
  delete process.env.QUIZER_MIMO_POLICIES;
  await assert.rejects(handler({auth,data}),{code:"MIMO_NOT_CONFIGURED"});
  process.env.QUIZER_MIMO_POLICIES=JSON.stringify({"image.direct":{workflowId:"qnext_image_direct",version:1}});
  asset.ownerId="other";
  await assert.rejects(handler({auth,data}),{code:"INVALID_IMAGE_ASSET"});
  assert.equal(uploads,0);asset.ownerId=uid;
  if(transport==="network failure"){
    await assert.rejects(handler({auth,data}),{code:"MIMO_OUTCOME_UNKNOWN"});
    assert.equal((await handler({auth,data})).status,"attention");
    assert.equal(uploads,1);
    assert.equal(calls.length,0);
    return;
  }
  const result=await handler({auth,data});
  assert.deepEqual(await handler({auth,data}),result);
  assert.equal(uploads,1);assert.equal(calls.length,1);
  assert.match(calls[0][0],/qnext_image_direct\/runs$/);
  const input=JSON.parse(calls[0][1].body).input;
  assert.equal(input.kind,"mimo_image_artifact");assert.equal(input.artifact_id,runId);assert.match(input.text,/What is drawn/);
  await handler({auth,data:{action:"chat.status",requestId}});
  assert.equal(saved[0].imageAssetId,"img");
});
}
