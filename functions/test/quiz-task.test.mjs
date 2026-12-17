import test from "node:test";
import assert from "node:assert/strict";
import {planQuiz,reserveBatch,finishBatch,cancelTask,fulfillment,assembleForReview} from "../src/mimo/quiz-task.js";
import {quizProgress,progressText,questionKey} from "../shared/quiz-fulfillment.js";
import {quizArtifact} from "../shared/quiz-artifact.js";
import {requestedCount} from "../shared/quiz-intent.js";
import {typedResult} from "../src/mimo/capabilities.js";

const request="Create a 30-question quiz on arithmetic";
const group=(topic,count)=>({topic,count,type:"open",difficulty:"easy"});
const plan=changes=>planQuiz({request,total:30,groups:[group("Addition",18),group("Sums",12)],
  maxCalls:8,budgetMicros:40000,runMicros:5000,...changes});
const question=n=>"\\begin{problem}Compute $"+n+"+1$.\\answer{"+(n+1)+"}\\begin{solution}Add one.\\end{solution}\\end{problem}";
const quiz=ids=>"\\quiztitle{Arithmetic}\n"+ids.map(question).join("\n");
const range=n=>Array.from({length:n},(_,i)=>i+1);
const run=(task,reply)=>{
  const {work,state}=reserveBatch(task,task.version);
  const source=reply??quiz(JSON.parse(work.context).slots);
  return finishBatch(state,state.version,work.call,source);
};

test("#91 exact quotas and deterministic remainder, invalid allocations rejected",()=>{
  assert.deepEqual(plan({groups:[group("A",7),group("B"),group("C")]}).quotas.map(x=>x.count),[7,12,11]);
  for(const groups of [[group("A",29)],[group("A",31)],[group("A",30),group("B")]])
    assert.throws(()=>plan({groups}),/QUOTA_MISMATCH/);
  assert.throws(()=>plan({runMicros:50001}));
});

test("#92 #94 #95 #98 #104 resume at 24/30, only six gaps, immutable ordered merge",()=>{
  let state=plan(),stored=[];
  for(let i=0;i<4;i++){
    const result=run(state);
    stored.push(...result.revisions);
    state=JSON.parse(JSON.stringify(result.state));
  }
  const gaps=[25,26,27,28,29,30];
  assert.deepEqual(fulfillment(state),{accepted:24,missing:gaps,counts:[18,6],quotaMet:false});
  assert.throws(()=>assembleForReview(state,stored),/INCOMPLETE_TASK/);
  assert.equal(assembleForReview(state,stored,{allowPartial:true}).partial,true);
  const started=reserveBatch(state,state.version);
  assert.deepEqual(JSON.parse(started.work.context).slots,gaps);
  assert.doesNotMatch(started.work.context,/revision|solution|answer|Compute \$1\+/);
  const result=finishBatch(started.state,started.state.version,started.work.call,quiz(gaps));
  assert.equal(result.state.status,"review");
  assert.equal(result.state.reservedMicros,25000);
  assert.deepEqual(result.state.slots.slice(0,24),state.slots.slice(0,24));
  assert.throws(()=>finishBatch(result.state,started.state.version,started.work.call,quiz(gaps)),/TASK_CHANGED/);
  const records=[...stored,...result.revisions].reverse();
  const merged=assembleForReview(result.state,records);
  assert.deepEqual(merged.report.counts,[18,12]);
  assert.equal(merged.requiresReview,true);
  assert.deepEqual(merged.ordered.map(q=>q.id),range(30).map(i=>"q"+i));
  records[0].question.prompt="mutated";
  assert.throws(()=>assembleForReview(result.state,records),/REVISION_MISMATCH/);
});

test("#93 #94 truncated prefix, duplicate across batches and wrong type cannot fill slots",()=>{
  const partial=run(plan(),quiz([1,2,1,4])+"\\begin{problem}Bad");
  assert.deepEqual(partial.revisions.map(r=>r.number),[1,2,4]);
  assert.equal(partial.state.duplicates,1);
  const next=reserveBatch(partial.state,partial.state.version);
  assert.deepEqual(JSON.parse(next.work.context).slots,[3,5,6,7,8,9]);
  const repeated=run(partial.state,quiz([1,5,6,7,8,9]).replace("1+1","1 + 1"));
  assert.equal(repeated.state.duplicates,2);
  assert.equal(fulfillment(repeated.state).missing[0],3);
  const bad=run(plan({groups:[{...group("Sums",30),type:"choice"}]}));
  assert.equal(bad.revisions.length,0);
  assert.notEqual(questionKey("a - b"),questionKey("a+b"));
  assert.notEqual(questionKey("x^2"),questionKey("x2"));
});

test("#92 #97 finite attempts, hard reservation, uncertain response and cancellation",()=>{
  const limited=run(plan({budgetMicros:5000})).state;
  assert.equal(limited.status,"budget_exhausted");
  assert.equal(fulfillment(limited).accepted,6);
  assert.equal(run(plan({maxCalls:1})).state.status,"retry_limit");
  assert.equal(run(run(plan(),"invalid").state,"invalid").state.status,"no_progress");
  const {state,work}=reserveBatch(plan(),1);
  assert.throws(()=>reserveBatch(state,state.version),/TASK_NOT_READY/);
  const unknown=finishBatch(state,state.version,work.call,null);
  assert.equal(unknown.state.status,"attention");
  assert.throws(()=>reserveBatch(unknown.state,unknown.state.version),/TASK_NOT_READY/);
  const stopped=cancelTask(state,state.version);
  assert.throws(()=>finishBatch(stopped,state.version,work.call,quiz(range(6))),/TASK_CHANGED/);
  assert.throws(()=>reserveBatch(stopped,stopped.version),/TASK_NOT_READY/);
});

test("#89 #93 #98 well-formed but short TeX and repeated statements get review diagnostics",()=>{
  const reply=quiz(range(24));
  const progress=quizProgress(quizArtifact(reply),request);
  assert.equal(progress.missing,6);
  assert.match(progressText(progress),/24 \/ 30.*6 missing/);
  const result=typedResult({reply,message:request},"quiz.generate");
  assert.match(result.outputs.find(o=>o.type==="quality_report").value[0],/6 missing/);
  const duplicate=quizProgress(quizArtifact(quiz([1,1,3])),"3 suallıq quiz hazırla");
  assert.deepEqual(duplicate.duplicates,[{number:2,prior:1}]);
  assert.equal(duplicate.missing,1);
  for(const text of ["Q29","about 30 questions","30-40 questions","10 questions and 20 questions","130 questions"])
    assert.equal(requestedCount(text),null);
});

test("#93 #95 every batch keeps the original language request and the first accepted title",()=>{
  const wording="Generate 30 questions on arithmetic. Questions in Turkish, solutions in Japanese.";
  let task=plan({request:wording});
  const stored=[];
  for(const [ids,title] of [[[],"Rejected"],[[1,2],"Sayılar"],[[3,4,5],"Different"]]){
    const {state,work}=reserveBatch(task,task.version);
    assert.equal(JSON.parse(work.context).request,wording);
    assert.match(work.message,/Honor separate languages/);
    const reply=quiz(ids).replace("Arithmetic",title);
    const next=finishBatch(state,state.version,work.call,reply);
    stored.push(...next.revisions);
    task=next.state;
  }
  assert.equal(assembleForReview(task,stored,{allowPartial:true}).title,"Sayılar");
  const unclear=run(plan(),"LANGUAGE_REQUIRED");
  assert.equal(unclear.state.status,"language_required");
  assert.equal(unclear.state.calls,1);
  assert.throws(()=>reserveBatch(unclear.state,unclear.state.version),/TASK_NOT_READY/);
});
