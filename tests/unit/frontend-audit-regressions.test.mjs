import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
const draftSource=read("js/services/drafts.js").replace(/^import.*\n/m,"").replaceAll("export function","function");
const assetSource=read("js/services/assets.js");
const uploads=assetSource.slice(assetSource.indexOf("let uploaded = new WeakMap()"),assetSource.indexOf("async function sendAsset")).replace("export function","function");
test("draft snapshots are immutable and owner scoped",()=>{
  const map=new Map(),timers=new Map();let id=0,uid="a";
  const drafts=new Function("getSession","localStorage","setTimeout","clearTimeout",draftSource+"\nreturn drafts;")(
    ()=>({user:{uid}}),{getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)},
    f=>{timers.set(++id,f);return id;},n=>timers.delete(n));
  const a=drafts("new"), obj={value:"first"};
  a.save(()=>obj);obj.value="later";for(const f of timers.values())f();
  assert.equal(a.read().value.value,"first");
  uid="b";assert.equal(drafts("new").read(),null);
  a.clear();assert.equal(a.read(),null);
});
test("different files with identical metadata cannot share an uploaded asset",async()=>{
  let calls=0,epoch=1,clear;
  const upload=new Function("document","getSession","sendAsset",uploads+"\nreturn uploadAsset;")(
    {addEventListener:(_,f)=>clear=f},()=>({epoch}),async()=>++calls);
  const a={name:"same.png",size:20,lastModified:1,type:"image/png"},b={...a};
  assert.equal(await upload(a),1);assert.equal(await upload(a),1);assert.equal(await upload(b),2);
  epoch++;assert.equal(await upload(a),3);clear();assert.equal(await upload(a),4);
});
test("draft save and publish share an exclusive editor lock",async()=>{
  const source=read("js/pages/quiz-editor.js");
  const start=source.indexOf("  async function exclusiveSave(work)"),end=source.indexOf("  bindForm(form",start);
  const root={inert:false},lock=new Function("root","let savingDraft=false;\n"+source.slice(start,end)+"\nreturn exclusiveSave;")(root);
  let finish,count=0;
  const first=lock(()=>{count++;return new Promise(r=>finish=r);});
  assert.equal(root.inert,true);
  await lock(()=>count++);
  assert.equal(count,1);
  finish();await first;assert.equal(root.inert,false);
  await lock(()=>count++);assert.equal(count,2);
  await assert.rejects(lock(()=>{throw Error("failure");}));
  assert.equal(root.inert,false);
});
test("CSS navigation checks the route generation before removing styles",()=>{
  const source=read("js/core/router.js");
  assert.match(source,/await ensureCSS\(styles, t\)/);
  const body=source.slice(source.indexOf("async function ensureCSS"),source.indexOf("async function show"));
  assert.match(body,/if \(isStale\(t\)\) return;\s*for \(const l/);
});
test("guide printing is routed and not dependent on a CDN script",()=>{
  assert.match(read("js/pages/guide.js"),/window\.print\(\)/);
  assert.doesNotMatch(read("guide.html"),/html2pdf|download-guide/);
});

test("immediate quiz checkpoint replaces pending snapshot and reports lost storage",()=>{
  let timer, value;
  const local={setItem:(key,v)=>{value=JSON.parse(v).value}};
  const factory=new Function("getSession","localStorage","setTimeout","clearTimeout",draftSource+"\nreturn drafts;");
  const store=factory(()=>({user:{uid:"a"}}),local,fn=>{timer=fn;return 1;},()=>{timer=null;})("quiz.example");
  store.save(()=>({removed:["committed","remaining"]}));
  assert.equal(store.save(()=>({removed:["remaining"],revision:"copy"}),{immediate:true}),true);
  assert.equal(timer,null);
  assert.deepEqual(value,{removed:["remaining"],revision:"copy"});
  local.setItem=()=>{throw new Error("quota")};
  assert.equal(store.save(()=>({removed:[]}),{immediate:true}),false);
  assert.equal(store.flush(),false);
});
