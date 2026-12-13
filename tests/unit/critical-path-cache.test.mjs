import test from "node:test";
import assert from "node:assert/strict";
import {createVerifiedCache} from "../../functions/src/bundles/verified-cache.js";

test("verified cache coalesces simultaneous reads and reuses immutable data",async()=>{
  let calls=0;
  const cache=createVerifiedCache();
  const load=async()=>++calls;
  assert.deepEqual(await Promise.all([cache.get("revision-a",100,load),cache.get("revision-a",100,load)]),[1,1]);
  assert.equal(await cache.get("revision-a",100,load),1);
  assert.equal(calls,1);
  assert.equal(await cache.get("revision-b",100,load),2);
});
test("verified cache bounds memory, expires data and never retains failures",async()=>{
  let now=0,calls=0;
  const cache=createVerifiedCache({maxBytes:10,maxEntries:2,ttlMs:100,now:()=>now});
  const load=async()=>++calls;
  assert.equal(await cache.get("a",4,load),1);
  now=101;
  assert.equal(await cache.get("a",4,load),2);
  await cache.get("b",4,load);
  await cache.get("c",4,load);
  assert.deepEqual(cache.stats(),{entries:2,bytes:8});
  await assert.rejects(cache.get("bad",2,async()=>{throw Error("failed");}));
  assert.equal(await cache.get("bad",2,async()=>42),42);
  const before=cache.stats();
  await cache.get("large",20,load);
  assert.deepEqual(cache.stats(),before);
});
