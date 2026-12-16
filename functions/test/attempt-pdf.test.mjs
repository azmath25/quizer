import test from "node:test";
import assert from "node:assert/strict";
import {assembleAttempt} from "../src/mimo/saved-quiz.js";
import {compileQuizPdf} from "../src/mimo/compiler-bridge.js";
import {makeQuizPdfSource} from "../src/mimo/quiz-pdf-source.js";

function fixture(){
  const owner={uid:"student",token:{email_verified:true}};
  const order=Array.from({length:21},(_,i)=>"q"+(21-i));
  const stored={studentId:"student",status:"submitted",order,quizRevisionId:"published",
    optionOrder:{q21:["b","a"]},quizTitle:"Riyaziyyat"};
  const reads=[];
  const db={doc(path){assert.equal(path,"attempts/attempt");return {get:async()=>({data:()=>stored})}}};
  const dispatch=async(auth,request)=>{
    assert.equal(auth,owner);
    assert.equal(request.action,"getAttemptResult");
    reads.push(request.offset);
    const items=order.slice(request.offset,request.offset+request.limit).map(id=>({
      itemId:id,points:1,statementLatex:id,options:[{id:"a",textLatex:"First"},{id:"b",textLatex:"Second"}],
      answer:{value:"PRIVATE"},grade:{feedbackLatex:"PRIVATE"},solution:{explanationLatex:"PRIVATE",
        solutionAssetBindings:{"private.png":"hidden"}},questionAssetBindings:{}
    }));
    return {data:{attempt:{...stored,attemptId:"attempt",canGrade:false},items}};
  };
  return {auth:owner,db,stored,dispatch,reads};
}

test("student PDF pins submitted items, pagination and shuffled choices without grading",async()=>{
  const f=fixture(), result=await assembleAttempt({attemptId:"attempt"},f);
  assert.deepEqual(f.reads,[0,20]);
  assert.deepEqual(result.questions.map(q=>q.statement),f.stored.order);
  assert.deepEqual(result.questions[0].options,["Second","First"]);
  assert.deepEqual(result.questions[1].options,["First","Second"]);
  assert.doesNotMatch(makeQuizPdfSource(result).source,/PRIVATE|hidden/);
  f.stored.status="timed_out";
  assert.equal((await assembleAttempt({attemptId:"attempt"},f)).questions.length,21);
});
test("active, abandoned, foreign, unverified and mixed payloads cannot use the compiler",async()=>{
  for(const patch of [{status:"active"},{status:"abandoned"},{studentId:"other"},{order:[]} ]){
    const f=fixture();Object.assign(f.stored,patch);
    await assert.rejects(compileQuizPdf(f.db,{auth:f.auth,data:{attemptId:"attempt"}},f.dispatch),{code:"failed-precondition"});
    assert.equal(f.reads.length,0);
  }
  const f=fixture();
  await assert.rejects(assembleAttempt({attemptId:"attempt",quizId:"draft"},f));
  await assert.rejects(assembleAttempt({attemptId:"attempt",questions:[]},f));
  f.auth.token.email_verified=false;
  await assert.rejects(assembleAttempt({attemptId:"attempt"},f));
  assert.equal(f.reads.length,0);
});
test("revision and item mismatches abort instead of mixing PDF pages",async()=>{
  for(const tamper of [d=>d.attempt.quizRevisionId="later",d=>d.items[0].itemId="other",d=>d.items.pop()]){
    const f=fixture(), read=f.dispatch;
    f.dispatch=async(...args)=>{const r=await read(...args);if(args[1].offset)tamper(r.data);return r};
    await assert.rejects(assembleAttempt({attemptId:"attempt"},f));
  }
});
