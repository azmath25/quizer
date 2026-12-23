import test from "node:test";
import assert from "node:assert/strict";
import {splitLabeledChoices} from "../../shared/labeled-choices.js";
import {parseLatex} from "../../shared/latex-parser.js";
import {validateProblem} from "../../shared/schema.js";

test("recover labeled options without treating an incomplete list or proof as a key",()=>{
  const parsed=splitLabeledChoices("Find x. (A) 1 (B) 2 (C) 3 (D) 4 (E) 5");
  assert.deepEqual(parsed,{statement:"Find x.",choices:["1","2","3","4","5"]});
  assert.deepEqual(splitLabeledChoices("Pick\nA. red\nB. blue",{minimum:2}).choices,["red","blue"]);
  assert.deepEqual(splitLabeledChoices("Pick A)x B)y C)z D)w").choices,["x","y","z","w"]);
  for(const bad of ["A. 2 B. 3 C. 4 D. 5","Find A. Then B.","Find. A) a C) b D) c E) d",
    "Pick A. 1 B. 2 C. 3 D. 4\nAnswer: C","Pick A) x B) y C) z D) "])
    assert.equal(splitLabeledChoices(bad),null);
});

test("only explicitly manual TeX can omit a choice key",()=>{
  const tex=String.raw`\begin{problem}[mode=manual]
Select a value.
\begin{choices}
\choice 1
\choice 2
\end{choices}
\end{problem}`;
  assert.throws(()=>parseLatex(tex.replace("[mode=manual]","")),/correctchoice/);
  const q=parseLatex(tex).quiz.questions[0];
  assert.equal(q.answerMode,"manual");
  assert.equal(q.answer,null);
  const content={type:"choice",answerMode:"manual",statementLatex:q.prompt,options:q.options.map(o=>({id:o.id,textLatex:o.text}))};
  assert.throws(()=>validateProblem(content,{correctOptionId:"o1"}));
  assert.throws(()=>validateProblem({...content,answerMode:"auto"},{correctOptionId:null}));
});
