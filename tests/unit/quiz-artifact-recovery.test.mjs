import test from "node:test";
import assert from "node:assert/strict";
import {quizArtifact,recoverQuizArtifact} from "../../shared/quiz-artifact.js";

function question(i){
  return "\\begin{problem}\nCompute $"+i+"+1$.\n\\answer{"+(i+1)+"}\n\\begin{solution}Add one.\\end{solution}\n\\end{problem}";
}
const quiz=n=>"\\quiztitle{Arithmetic}\n"+Array.from({length:n},(_,i)=>question(i+1)).join("\n");
const valid=quiz(24);

test("complete 30-question quiz is unchanged",()=>{
  const complete=quiz(30);
  assert.deepEqual(recoverQuizArtifact(complete),quizArtifact(complete));
  assert.equal(recoverQuizArtifact(complete).count,30);
});
test("truncated quiz keeps exactly its valid 24-question prefix",()=>{
  for(const tail of ["\\begin{problem}\nCompute $\\frac{25","\\begin{problem}\\begin{choices}\\choice 1","\\begin{problem}No answer key.\\end{problem}","\\begin{problem}\\input{foo"]){
    for(const fence of ["","\x60\x60\x60latex\n"]){
      const recovered=recoverQuizArtifact(fence+valid+"\n"+tail);
      assert.equal(recovered.count,24);
      assert.equal(recovered.partial,true);
      assert.equal(recovered.source,valid);
      assert.equal(quizArtifact(recovered.source).count,24);
    }
  }
});
test("broken middle question is never silently skipped",()=>{
  const prefix=quiz(4);
  const recovered=recoverQuizArtifact(prefix+"\n\\begin{problem}No answer key.\\end{problem}\n"+question(6));
  assert.equal(recovered.source,prefix);
  assert.equal(recovered.count,4);
  assert.equal(recovered.partial,true);
});
test("no complete valid question gives no artifact",()=>{
  assert.equal(recoverQuizArtifact("\\quiztitle{Arithmetic}\\begin{problem}Incomplete"),null);
  assert.equal(recoverQuizArtifact("ordinary chat"),null);
});
