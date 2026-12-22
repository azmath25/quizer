import test from "node:test";
import assert from "node:assert/strict";
import {privateDiagramCopy} from "../../js/components/preview-images.js";
import {validateProblem} from "../../shared/schema.js";
import {changedQuizSlots} from "../../js/pages/quiz-save-diff.js";

const row={itemId:"itm_one",problemId:"prb_one",problemRevisionId:"prv_one",points:3,
  content:{type:"choice",answerMode:"auto",statementLatex:"Find the angle. \\includegraphics{fig.png}",
    options:[{id:"a",textLatex:"30"},{id:"b",textLatex:"60"}],defaultPoints:2,
    questionAssetBindings:{"fig.png":"ast_old"},contentHash:"old",revisionNumber:4},
  grading:{correctOptionId:"b",acceptedAnswers:[],tolerance:0.000001,gradingVersion:1,
    explanationLatex:"Compare \\includegraphics{fig.png} and \\includegraphics{answer.png}",
    rubricLatex:"Explain why.",solutionAssetBindings:{"fig.png":"ast_old","answer.png":"ast_solution"}}};

test("diagram replacement retains matching solution aliases, other diagrams and the grading key",()=>{
  const before=structuredClone(row);
  const copy=privateDiagramCopy(row,new Map([["fig.png","ast_new"]]),"Triangle");
  validateProblem(copy.content,copy.grading);
  assert.equal(copy.metadata.bankVisibility,"private");
  assert.equal(copy.content.questionAssetBindings["fig.png"],"ast_new");
  assert.deepEqual(copy.grading.solutionAssetBindings,{"fig.png":"ast_new","answer.png":"ast_solution"});
  assert.equal(copy.grading.correctOptionId,"b");
  assert.equal(copy.content.defaultPoints,2);
  assert.deepEqual(row,before);
  assert.throws(()=>privateDiagramCopy(row,new Map([["wrong.png","ast_new"]]),"Triangle"));
});

test("two slots may use the same original problem without both being updated",()=>{
  const other={...row,itemId:"itm_two"};
  const next={...row,problemId:"prb_private",problemRevisionId:"prv_private"};
  assert.deepEqual(changedQuizSlots([next,other],[row,other],[row.itemId,other.itemId]),[next]);
});

test("missing diagrams preserve order, existing assets, and unfilled option slots",async()=>{
  const {diagramSlots}=await import("../../js/components/preview-images.js");
  const source=structuredClone(row);
  const c=source.content;
  c.statementLatex+=" [Diagram required]";
  c.options[0].textLatex+=" [Diagram required]";
  c.options[1].textLatex+=" [Diagram required]";
  c.questionAssetBindings["missing-diagram-1.png"]="ast_bound";
  c.statementLatex+=" \\includegraphics{missing-diagram-1.png}";
  const {aliases}=diagramSlots(source);
  assert.deepEqual([...aliases],["missing-diagram-2.png","missing-diagram-3.png","missing-diagram-4.png"]);
  const copy=privateDiagramCopy(source,new Map([["missing-diagram-3.png","ast_new"]]),"Triangle");
  validateProblem(copy.content,copy.grading);
  assert.equal(copy.content.statementLatex,c.statementLatex);
  assert.equal(copy.content.options[0].textLatex,"30 \\includegraphics{missing-diagram-3.png}");
  assert.equal(copy.content.options[1].textLatex,"60 [Diagram required]");
  assert.equal(copy.content.questionAssetBindings["missing-diagram-3.png"],"ast_new");
  assert.deepEqual(copy.grading.solutionAssetBindings,source.grading.solutionAssetBindings);
});
