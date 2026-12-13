import test from "node:test";
import assert from "node:assert/strict";
import {createQuizerDraftCompatibility} from "../../functions/src/neon/draft-compat.js";
const actor={uid:"teacher_1",role:"teacher",emailVerified:true,accountStatus:"active"};
const slots=Array.from({length:20},(_,i)=>({itemId:"item_"+i,problemId:"problem_"+(i%10),problemRevisionId:"rev_"+(i%10),points:i+1}));
const source=pin=>({problemId:pin.problemId,revisionId:pin.revisionId,problem:{ownerId:actor.uid,lifecycle:"active"},content:{statementLatex:"$x$"},grading:{acceptedAnswers:["1"]}});
function fixture({batchError,wrongIdentity=false,fresh=true}={}){
  const calls={origins:0,batch:0,single:0,recheck:0,retained:0};
  const reader=createQuizerDraftCompatibility({enabled:true,
    resolveActor:async()=>actor,
    loadOwnedDraft:async()=>({quiz:{ownerId:actor.uid,publishedRevisionId:"pub_1"},draft:{version:1}}),
    loadSlots:async()=>slots,
    resolveOrigin:async()=>{throw Error("unexpected individual origin lookup");},
    resolveOrigins:async({problemIds})=>{calls.origins++;assert.equal(problemIds.length,10);return problemIds.map(()=>"neon_revision");},
    neonReader:{
      async getProblemBatchForTeacher({pins}){calls.batch++;assert.equal(pins.length,10);if(batchError)throw batchError;return pins.map((p,i)=>source(wrongIdentity&&i===0?{...p,revisionId:"wrong"}:p));},
      async getProblemForTeacher(pin){calls.single++;return source(pin);}
    },
    readLegacySource:async()=>{throw Error("unexpected legacy lookup");},
    readRetainedSource:async()=>{calls.retained++;throw Error("unexpected retained fallback");},
    recheckDraft:async({problemRefs})=>{calls.recheck++;assert.equal(problemRefs.length,20);return fresh;}
  });
  return {calls,load:()=>reader.getItems({auth:{uid:actor.uid},quizId:"quiz_1",itemIds:slots.map(s=>s.itemId)})};
}
test("20 slots and 10 unique pins use one origin lookup and one authorized SQL batch",async()=>{
  const f=fixture(),r=await f.load();
  assert.deepEqual(r.items.map(s=>s.itemId),slots.map(s=>s.itemId));
  assert.equal(r.items[19].points,20);
  assert.deepEqual(f.calls,{origins:1,batch:1,single:0,recheck:1,retained:0});
});
test("owner-only batch miss falls back to the independently authorized reader",async()=>{
  const f=fixture({batchError:Object.assign(Error("not owned"),{reason:"RESOURCE_UNAVAILABLE"})});
  assert.equal((await f.load()).items.length,20);
  assert.equal(f.calls.single,20);assert.equal(f.calls.recheck,1);
});
test("database outages and wrong batch identities fail closed",async()=>{
  const f=fixture({batchError:Error("SQL unavailable")});await assert.rejects(f.load(),/SQL unavailable/);
  assert.equal(f.calls.single,0);assert.equal(f.calls.retained,0);
  const g=fixture({wrongIdentity:true});await assert.rejects(g.load(),/pinned slot/);
  assert.equal(g.calls.single,0);
});
test("batched content cannot bypass final draft version recheck",async()=>{
  const f=fixture({fresh:false});await assert.rejects(f.load(),/changed while loading/);
  assert.equal(f.calls.recheck,1);
});

test("a 100-question snapshot keeps order, chunks SQL and rechecks the complete pin set once",async()=>{
  const rows=Array.from({length:100},(_,i)=>({itemId:"i_"+i,problemId:"p_"+i,problemRevisionId:"v_"+i,points:1}));
  let checks=0,groups=0,fresh=true;
  const reader=createQuizerDraftCompatibility({enabled:true,resolveActor:async()=>actor,
    loadOwnedDraft:async()=>({quiz:{ownerId:actor.uid},draft:{version:8,itemOrder:rows.map(r=>r.itemId)}}),
    loadSlots:async()=>rows,resolveOrigin:async()=>{throw Error();},
    resolveOrigins:async({problemIds})=>{assert.equal(problemIds.length,50);return problemIds.map(()=>"neon_revision");},
    neonReader:{getProblemForTeacher:async()=>{throw Error();},getProblemBatchForTeacher:async({pins})=>{
      groups++;assert.equal(pins.length,50);return pins.map(source);}},
    readLegacySource:async()=>{throw Error();},readRetainedSource:async()=>{throw Error();},
    recheckDraft:async({problemRefs})=>{checks++;assert.equal(problemRefs.length,100);return fresh;}});
  const load=()=>reader.snapshot({auth:{uid:actor.uid},quizId:"q"});
  const result=await load();
  assert.deepEqual(result.items,rows);assert.equal(result.questions.length,100);
  assert.equal(groups,2);assert.equal(checks,1);
  fresh=false;await assert.rejects(load(),/changed/);
});
