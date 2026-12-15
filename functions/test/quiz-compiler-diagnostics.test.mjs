import test from "node:test";
import assert from "node:assert/strict";
import {compileQuizPdf} from "../src/mimo/compiler-bridge.js";

const auth={uid:"math_teacher",token:{email_verified:true}};
const db={doc:()=>({get:async()=>({exists:true,data:()=>({role:"teacher"})})}),
  runTransaction:fn=>fn({get:async()=>({data:()=>null}),set(){}})};
const data={title:"A\nB",questions:[
  {statement:"First\nquestion",options:["Alpha","Beta"],bindings:{}},
  {statement:"Second",options:["Gamma","Line 1\r\nLine 2"],bindings:{}}]};

test("private PDF errors report the question and option without sending raw logs or source maps",async t=>{
  let status=422,detail=null,posts=0;
  t.mock.method(globalThis,"fetch",async(url,opts)=>{
    if(!opts.method)return new Response("fake.test.token");
    const body=JSON.parse(opts.body);
    assert.deepEqual(Object.keys(body).sort(),["engine","images","source"]);
    posts++;
    const line=body.source.split(/\r?\n/).findIndex(s=>s==="Line 2")+1;
    assert.ok(line);
    return Response.json({detail:detail??("./job.tex:"+line+": Undefined control sequence.\nPRIVATE_LOG")},{status});
  });
  for(status of [400,422]){
    await assert.rejects(compileQuizPdf(db,{auth,data}),error=>{
      assert.equal(error.code,"invalid-argument");
      assert.deepEqual(error.details,{reason:"PDF_LATEX_FIELD",question:2,field:"option B"});
      assert.match(error.message,/Question 2 · option B: Unsupported command/);
      assert.doesNotMatch(error.message,/PRIVATE_LOG|job\.tex/);
      return true;
    });
  }
  for(detail of ["./job.tex:1: PRIVATE_LOG","./job.tex:900: PRIVATE_LOG","a".repeat(13000)]){
    await assert.rejects(compileQuizPdf(db,{auth,data}),error=>{
      assert.doesNotMatch(error.message,/PRIVATE_LOG|Question/);
      assert.match(error.message,/LaTeX compilation failed/);
      return true;
    });
  }
  assert.equal(posts,5);
});
