import test from "node:test";
import assert from "node:assert/strict";
import {routeTurn,parseRoute} from "../src/mimo/route-turn.js";
import {convertPages} from "../src/mimo/private-draft.js";
import {buildApprovedImportRecords} from "../shared/ai-reviewed-import-core.js";
import {editFromChat} from "../../js/services/chat-draft.js";
const fail=code=>{throw Error(code);};
test("model chooses from a bounded list without authority to publish or query arbitrary records",async()=>{
  const plan=await routeTurn({}, {message:"help me think through this example",requestId:"route_request_12345"},async(req,binding)=>{
    assert.equal(binding.costLimitUsd,.003);
    assert.equal(JSON.parse(req.data.context).request,"help me think through this example");
    return {reply:'{"action":"workflow","capability":"math.hint"}'};
  },fail);
  assert.equal(plan.capability,"math.hint");
  for(const item of [{action:"publish"},{action:"image",title:"",number:0},
    {action:"workflow",capability:"sql"},{action:"link",title:"x",quizId:"fake"},
    {action:"replace",title:"",number:3,before:"",after:"anything"}])
    assert.throws(()=>parseRoute(JSON.stringify(item),fail),/MIMO_INVALID_RESPONSE/);
});
test("failed TikZ keeps question, page and label in an editable draft without changing original",async()=>{
  const q={printed_number:"7",statement_latex:"Find x. \\includegraphics{fig-q1-1.png}",question_type:"short_answer",
    options:[],answer:"2",has_figure:true,figure_description:"Triangle ABC",diagram_requires_reconstruction:true,
    continuation:"complete",review_required:true,review_reasons:[],uncertain_spans:[]};
  const page={schema:"mimo.extracted_page.v1",quality_status:"review_required",questions:[q],
    source:{document_id:"doc",source_artifact_id:"source",page_artifact_id:null,page_number:3,page_count:4,sha256:"a".repeat(64)}};
  const draft=await convertPages([{page,figures:[{status:"failed",question_index:1,alias:"fig-q1-1.png"}]}],"Geometry",()=>assert.fail());
  assert.deepEqual(draft.missingFigures,[{page:3,position:1,printed:"7",description:"Triangle ABC"}]);
  assert.match(draft.items[0].content.statementLatex,/Diagram required/);
  assert.equal(draft.published,false);
  assert.equal(q.has_figure,true);
  const {missingFigures,...approved}=draft;
  assert.equal(buildApprovedImportRecords(approved,{title:"Geometry"}).length,1);
});
function fixture(){
  const writes=[];
  const row={itemId:"slot",problemRevisionId:"original",points:4,content:{type:"short",statementLatex:"Find x.\n[Diagram required]",questionAssetBindings:{}},grading:{acceptedAnswers:["2"]}};
  const deps={current:()=>true,approve:()=>true,choose:()=>assert.fail(),upload:async()=>"asset",
    api:async(action,body)=>{
      if(action==="listMyQuizzes")return {items:[{quizId:"owned",title:"Geometry"}]};
      if(action==="getQuizDraft")return {draft:{version:5,itemOrder:["a","b","slot"]},items:[row]};
      if(action==="getQuizDraftItems")return {items:[row]};
      writes.push({action,body});return {problemId:"private",revisionId:"new"};
    }};
  return {writes,deps,row};
}
test("lookup and attach a diagram to one private slot, keeping answers and score",async()=>{
  const {writes,deps,row}=fixture();
  const target=await editFromChat({action:"link",title:"Geometry"},null,null,deps);
  await editFromChat({action:"image",number:3,title:""},target,{type:"image/png",size:12,name:"myfile.png"},deps);
  assert.equal(writes.length,2);
  assert.equal(writes[0].body.content.questionAssetBindings["diagram.png"],"asset");
  assert.doesNotMatch(writes[0].body.content.statementLatex,/Diagram required/);
  assert.deepEqual(writes[0].body.grading.acceptedAnswers,["2"]);
  assert.equal(writes[0].body.metadata.bankVisibility,"private");
  assert.deepEqual(writes[1],{action:"saveQuizDraft",body:{quizId:"owned",expectedDraftVersion:5,
    upsertItems:[{itemId:"slot",problemId:"private",problemRevisionId:"new",points:4}]}});
  assert.match(row.content.statementLatex,/Diagram required/);
});
test("conflicting or cancelled edits cannot save a draft",async()=>{
  const {writes,deps}=fixture();
  const plan={action:"replace",number:3,title:"Geometry",before:"absent",after:"new"};
  await assert.rejects(editFromChat(plan,null,null,deps),/Quote a unique/);
  plan.before="Find x.";
  await editFromChat(plan,null,null,{...deps,approve:()=>false});
  assert.equal(writes.length,0);
  await editFromChat(plan,null,null,deps);
  assert.match(writes[0].body.content.statementLatex,/new/);
  assert.equal(writes[1].body.expectedDraftVersion,5);
});

test("Auto may choose the diagram generator for indirect text requests only",async()=>{
  const message="ABCD düzbucaqlısının təsvirini istəyirəm";
  const reply='{"action":"diagram"}';
  const plan=await routeTurn({}, {message,requestId:"route_diagram_12345"},async({data})=>{
    assert.ok(data.message.includes(reply));
    assert.equal(JSON.parse(data.context).request,message);
    return {reply};
  },fail);
  assert.deepEqual(plan,{action:"diagram"});
  for(const kind of ["pdf","image"])
    assert.throws(()=>parseRoute(reply,fail,kind),/MIMO_INVALID_RESPONSE/);
  assert.throws(()=>parseRoute('{"action":"diagram","prompt":"override"}',fail),/MIMO_INVALID_RESPONSE/);
});
