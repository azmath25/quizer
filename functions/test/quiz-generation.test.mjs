import test from "node:test";
import assert from "node:assert/strict";
import {generationPlan,reviewTex} from "../src/mimo/quiz-generation.js";
import {parseLatex} from "../shared/latex-parser.js";
import {batchCount} from "../shared/quiz-distribution.js";
import {routeTurn} from "../src/mimo/route-turn.js";

const fail=code=>{throw Error(code);};
const config={uid:"abc",threadId:null,message:"30 suallıq quiz hazırla: 10 asan cəbr, 12 orta həndəsə, 8 çətin ehtimal"};
const make=data=>generationPlan({...config,...data},fail);

test("#91 #92 activation, local routing, quotas, plan binding and hard budgets",async t=>{
  const original={...process.env};
  t.after(()=>{process.env=original;});
  delete process.env.QUIZER_MIMO_POLICIES;
  process.env.QUIZER_MIMO_NEXT="true";
  delete process.env.QUIZER_MIMO_QUIZ_BATCH;
  assert.throws(()=>make(),/CAPABILITY_UNAVAILABLE/);
  process.env.QUIZER_MIMO_QUIZ_BATCH="true";
  const {preview}=make();
  assert.deepEqual(preview.groups.map(g=>[g.count,g.difficulty,g.topic]),[[10,"easy","cəbr"],[12,"medium","həndəsə"],[8,"hard","ehtimal"]]);
  assert.equal(preview.minimum,6);
  assert.equal(preview.maxCalls,8);
  assert.equal(preview.budgetMicros,400000);
  assert.notEqual(make({uid:"another"}).preview.digest,preview.digest);
  assert.notEqual(make({threadId:"another"}).preview.digest,preview.digest);
  assert.deepEqual(await routeTurn({}, {...config,requestId:"request_1234567890"},()=>fail("paid"),fail),{action:"workflow",capability:"quiz.generate"});
  assert.equal(make({message:"Generate 31 questions about algebra and geometry"}).preview.groups[0].count,16);
  assert.equal(make({message:"Generate 19 multiple choice questions on arithmetic"}).preview.groups[0].type,"choice");
  assert.throws(()=>make({message:"Generate 30 questions: 20 easy algebra, 11 hard geometry"}),/INVALID_DISTRIBUTION/);
  assert.throws(()=>make({message:"Generate 21 questions: "+Array.from({length:21},(_,i)=>"topic"+i).join(",")}),/QUIZ_BUDGET_LIMIT/);
  for(const s of ["Generate 101 questions","Generate 3 questions","Change Q29","Generate 10–20 questions","Generate around 12 problems","Generate 12 questions from attached files"])
    assert.equal(batchCount(s),null,s);
});

test("#95 private review preserves choices, alternative keys, points and solutions",()=>{
  const {quiz}=parseLatex(String.raw`\quiztitle{Arithmetic}
\begin{problem}[points=4]One?\begin{choices}\choice 0\correctchoice 1\end{choices}\begin{solution}One.\end{solution}\end{problem}
\begin{problem}Two?\answer{2|two}\begin{solution}Two.\end{solution}\end{problem}`);
  const next=parseLatex(reviewTex(quiz.questions,"Ədədlər və əməllər")).quiz;
  assert.equal(next.title,"Ədədlər və əməllər");
  for(const title of [undefined,"Title","generated","",String.raw`}\input{bad}`,"Broken\nheading"]){
    assert.equal(parseLatex(reviewTex(quiz.questions,title)).quiz.title,"№ 1–2");
  }
  assert.equal(next.questions[0].points,4);
  assert.equal(next.questions[0].answer,"o2");
  assert.deepEqual(next.questions[1].answers,["2","two"]);
  assert.equal(next.questions[1].explanation,"Two.");
  assert.throws(()=>reviewTex([{...quiz.questions[0],answer:"o9"}]));
});

test("#91 output languages do not consume topic quotas or create extra calls",t=>{
  const before=process.env;
  process.env={...before,QUIZER_MIMO_NEXT:"true",QUIZER_MIMO_QUIZ_BATCH:"true"};
  t.after(()=>{process.env=before;});
  for(const [message,topics] of [
    ["30 suallıq cəbr testi hazırla. Suallar türkcə, həllər azərbaycanca olsun.",["cəbr testi"]],
    ["30 suallıq test hazırla: 10 cəbr, 20 həndəsə. Suallar fransızca, həllər Azərbaycan dilində olsun.",["cəbr","həndəsə"]],
    ["Create 30 questions on algebra, questions in Japanese and solutions in Greek.",["algebra"]],
    ["Generate 30 questions: 12 algebra, 18 geometry. Write solutions in Spanish.",["algebra","geometry"]],
  ]){
    const {plan,preview}=make({message});
    assert.equal(plan.request,message);
    assert.deepEqual(plan.groups.map(q=>q.topic),topics);
    assert.equal(preview.total,30);
    assert.equal(preview.minimum,plan.groups.reduce((n,g)=>n+Math.ceil(g.count/6),0));
  }
});
