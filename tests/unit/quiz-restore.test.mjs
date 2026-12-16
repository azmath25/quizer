import test from "node:test";
import assert from "node:assert/strict";
import {restoreQuizChanges,slotSignature} from "../../js/pages/quiz-save-diff.js";
const slots=[{itemId:"A",problemId:"p",problemRevisionId:"r",points:1}];
const base={fields:{title:"before",description:""},version:1,structure:slotSignature(["A"],slots)};
const saved={base,order:["A"],slots,removed:[],fields:{title:"local",description:""}};
test("restore combines independent edits without overwriting remote metadata",()=>{
  const current={...base,version:2,fields:{title:"before",description:"remote"},structure:slotSignature([],[])};
  assert.deepEqual(restoreQuizChanges(saved,current),{fields:{title:"local"},useLocal:false});
  assert.throws(()=>restoreQuizChanges({...saved,base:null},current),/compatible/);
  assert.throws(()=>restoreQuizChanges(saved,{...current,fields:{...current.fields,title:"remote"}}),/Conflicting/);
});
test("intersecting structural edits require review, remote-only edits survive",()=>{
  const changed={...saved,order:[],slots:[],removed:["A"]};
  const current={...base,version:2,structure:slotSignature(["A"],[{...slots[0],points:5}])};
  assert.throws(()=>restoreQuizChanges(changed,current),/Questions changed/);
  assert.equal(restoreQuizChanges(changed,base).useLocal,true);
  assert.equal(restoreQuizChanges(changed,{...current,structure:slotSignature([],[])}).useLocal,false);
});
