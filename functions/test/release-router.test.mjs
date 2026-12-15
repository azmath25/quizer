import assert from "node:assert/strict";
import test from "node:test";
import {smokeRouter} from "../../scripts/release/check-router.mjs";

test("router probe is project scoped, cost capped and stable across repeated invocations",async()=>{
  const keys=[];
  const run=(reply,version=2)=>smokeRouter("test_project_key_not_a_real_secret",async(url,opts)=>{
    assert.equal(url,"https://mimo-execution-993130348924.europe-west1.run.app/v1/workflows/qnext_chat_route/runs");
    keys.push(opts.headers["Idempotency-Key"]);
    const payload=JSON.parse(opts.body);
    assert.equal(payload.cost_mode,"hard");
    assert.equal(payload.cost_limit_usd,0.003);
    assert.equal(payload.version,2);
    assert.equal(payload.background,false);
    assert.deepEqual(JSON.parse(payload.input).recent_history,[]);
    return Response.json({id:"11111111-1111-4111-8111-111111111111",version,status:"completed",
      output:{exports:{reply:JSON.stringify(reply)}}});
  });
  const read={action:"read",title:"Algebra Practice",number:17};
  await run(read);
  await assert.rejects(run({...read,number:18}),/Wrong router/);
  await assert.rejects(run(read,1),/Incomplete router/);
  await assert.rejects(run({...read,action:"delete"}),/Invalid router/);
  assert.equal(keys.length,4);
  assert.match(keys[0],/^quizer-[a-f0-9]{64}$/);
  assert.equal(new Set(keys).size,1);
});
