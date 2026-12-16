// Local copy of immutable, already authorized question content only.
// Fresh authorization, answers and grading always come from the server.
import {getSession} from "../firebase-client.js";
import {resolveImages} from "./assets.js";
const TTL=7*24*3600*1000, MAX_IMAGES=64*1024*1024;
let opening, generation=0, active=0;
const queue=[], urls=new Map(), flights=new Map(), scopeFlights=new Map(), scopes=new Map();
let imageWrites=0;
function db(){
  if(!opening)opening=new Promise((done,fail)=>{
    const request=indexedDB.open("quizer-authorized-content-v1",1);
    const timeout=setTimeout(()=>fail(Error("Local storage unavailable.")),1000);
    request.onupgradeneeded=()=>{
      const d=request.result;
      for(const name of ["questions","images"]){
        const store=d.createObjectStore(name,{keyPath:"key"});
        store.createIndex("scope","scope");
        store.createIndex("time","at");
      }
    };
    request.onsuccess=()=>{clearTimeout(timeout);done(request.result);};
    request.onerror=()=>{clearTimeout(timeout);fail(request.error);};
    request.onblocked=()=>{clearTimeout(timeout);fail(Error("Local storage blocked."));};
  }).catch(()=>null);
  return opening;
}
function read(req){return new Promise((done,fail)=>{req.onsuccess=()=>done(req.result);req.onerror=()=>fail(req.error);});}
function txDone(tx){return new Promise((done,fail)=>{tx.oncomplete=done;tx.onabort=tx.onerror=()=>fail(tx.error);});}
const valid=(scope)=>scope.epoch===getSession().epoch&&scope.uid===getSession().user?.uid&&scope.generation===generation;
const key=(scope,id)=>JSON.stringify([scope.key,scope.revision,id]);
function revoke(entry){if(entry?.url?.startsWith("blob:"))URL.revokeObjectURL(entry.url);}
document.addEventListener("session-cleared",()=>{
  ++generation;
  for(const entry of urls.values())revoke(entry);
  urls.clear();flights.clear();scopeFlights.clear();scopes.clear();
  void db().then(d=>{
    if(!d)return;
    const t=d.transaction(["questions","images"],"readwrite");
    t.objectStore("questions").clear();t.objectStore("images").clear();
    return txDone(t);
  }).catch(()=>{});
});
export async function quizCache(attemptId,revision=null,{immediate=false,hydrate=true}={}){
  const {user,epoch}=getSession();
  const scope={uid:user?.uid,epoch,generation,key:JSON.stringify([user?.uid,attemptId]),revision,items:new Map()};
  if(!scope.uid)return scope;
  const prior=scopes.get(scope.key);
  if(prior&&valid(prior)&&(!revision||prior.revision===revision))return prior;
  const flightKey=JSON.stringify([scope.key,revision,epoch,generation]);
  if(scopeFlights.has(flightKey))return scopeFlights.get(flightKey);
  const rememberScope=value=>{
    if(!valid(value))return;
    scopes.delete(value.key);scopes.set(value.key,value);
    while(scopes.size>12)scopes.delete(scopes.keys().next().value);
  };
  // A freshly authorized, pinned revision can render without IndexedDB.
  // Hydration only fills missing immutable content; it cannot overwrite a
  // question already returned by the server while the local read was pending.
  if(immediate&&revision){rememberScope(scope);if(!hydrate)return scope;}
  // Reuse a pending resume read if authorization arrived before IndexedDB.
  const preload=revision&&scopeFlights.get(JSON.stringify([scope.key,null,epoch,generation]));
  const task=(async()=>{
    try{
      if(preload){
        const cached=await preload;
        if(valid(scope)&&cached.revision===revision){
          for(const [id,item] of cached.items)if(!scope.items.has(id))scope.items.set(id,item);
          return scope;
        }
      }
      const d=await db();if(!d||!valid(scope))return scope;
      const rows=await read(d.transaction("questions").objectStore("questions").index("scope").getAll(scope.key));
      if(!valid(scope))return scope;
      const recent=rows.filter(row=>Date.now()-row.at<TTL).sort((a,b)=>b.at-a.at);
      scope.revision=revision||recent[0]?.revision||null;
      for(const row of recent)if(row.revision===scope.revision&&!scope.items.has(row.item.itemId))scope.items.set(row.item.itemId,row.item);
    }catch{}
    return scope;
  })();
  scopeFlights.set(flightKey,task);
  task.then(value=>{
    // A late speculative read must not replace a newer pinned runner.
    if ((!immediate || !revision) && scopes.get(scope.key) === prior) rememberScope(value);
  }).finally(()=>{if(scopeFlights.get(flightKey)===task)scopeFlights.delete(flightKey);});
  return immediate&&revision?scope:task;
}
export function pinCache(scope,revision){
  if(scope.revision!==revision){scope.items.clear();scope.revision=revision;}
}
export function cacheHints(scope,ids=null){
  const cachedItemIds=(ids||[...scope.items.keys()]).filter(id=>scope.items.has(id)).slice(0,100);
  return valid(scope)&&scope.revision&&cachedItemIds.length?{cachedRevisionId:scope.revision,cachedItemIds}:{};
}
export function restoreQuestion(scope,row){
  if(row.contentCached){
    const content=valid(scope)&&scope.items.get(row.itemId);
    if(!content)throw Error("Cached question unavailable. Reload the question.");
    const {contentCached,...fresh}=row;
    return {...content,...fresh};
  }
  return row;
}
const STATIC=["itemId","problemId","problemRevisionId","points","type","answerMode","statementLatex","options","questionAssetBindings"];
let writes=0;
export function storeQuestion(scope,row){
  if(!valid(scope)||!scope.revision||!row?.itemId||typeof row.statementLatex!=="string"||!Array.isArray(row.options))return;
  const item=Object.fromEntries(STATIC.filter(k=>Object.hasOwn(row,k)).map(k=>[k,row[k]]));
  scope.items.set(item.itemId,item);
  void db().then(d=>{
    if(!d||!valid(scope))return;
    const t=d.transaction("questions","readwrite");
    t.objectStore("questions").put({key:key(scope,item.itemId),scope:scope.key,revision:scope.revision,at:Date.now(),item});
    return txDone(t);
  }).catch(()=>{});
  if(++writes%50===1)void prune();
}
async function prune(){
  try{
    const d=await db();if(!d)return;
    for(const [name,cap] of [["questions",1500],["images",MAX_IMAGES]]){
      const t=d.transaction(name,"readwrite"),store=t.objectStore(name);
      let size=0;
      const req=store.index("time").openCursor(null,"prev");
      req.onsuccess=()=>{const c=req.result;if(!c)return;size+=name==="images"?(c.value.bytes||0):1;
        if(size>cap||Date.now()-c.value.at>TTL)c.delete();c.continue();};
      await txDone(t);
    }
  }catch{}
}
function slot(fn,foreground=false){
  return new Promise((resolve,reject)=>{
    const start=()=>{active++;Promise.resolve().then(fn).then(resolve,reject).finally(()=>{active--;pump();});};
    if(foreground)queue.unshift(start);else queue.push(start);
    pump();
  });
}
function pump(){while(active<4&&queue.length)queue.shift()();}
export function peekQuizImages(scope,bindings={}){
  if(!valid(scope))return {};
  return Object.fromEntries(Object.entries(bindings).flatMap(([alias,id])=>{
    const entry=urls.get(key(scope,id));
    return entry&&entry.expires>Date.now()?[[alias,entry.url]]:[];
  }));
}
async function localImage(scope,id){
  const d=await db();if(!d||!valid(scope))return null;
  try{
    const row=await read(d.transaction("images").objectStore("images").get(key(scope,id)));
    if(valid(scope)&&row?.blob instanceof Blob&&Date.now()-row.at<TTL)return row.blob;
  }catch{}
  return null;
}
async function image(scope,id,local,signed){
  if(!valid(scope))throw Error("Account changed.");
  let blob=await local,url;
  if(!blob){
    try{
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
      try{
        const response=await fetch(await signed(),{signal:controller.signal,referrerPolicy:"no-referrer"});
        if(!response.ok)throw Error("Image unavailable.");
        blob=await response.blob();
        if(!blob.type.startsWith("image/")||blob.size>8*1024*1024)blob=null;
      }finally{clearTimeout(timer);}
    }catch{}
    if(blob&&scope.persistImages!==false){
      void db().then(d=>{
        if(!d||!valid(scope))return;
        const t=d.transaction("images","readwrite");
        t.objectStore("images").put({key:key(scope,id),scope:scope.key,revision:scope.revision,at:Date.now(),bytes:blob.size,blob});
        return txDone(t);
      }).then(()=>{if(++imageWrites%8===1)void prune();}).catch(()=>{});
    }
  }
  if(!valid(scope))throw Error("Account changed.");
  if(blob){url=URL.createObjectURL(blob);}
  else{
    // Buckets without CORS may still allow normal image loading. Do not
    // pretend the bytes were persisted; use the authorized signed URL.
    url=await signed();
    await new Promise((done,fail)=>{
      const img=new Image(),timer=setTimeout(()=>fail(Error("Diagram timed out.")),10000);
      img.onload=()=>{clearTimeout(timer);done();};img.onerror=()=>{clearTimeout(timer);fail(Error("Diagram unavailable."));};img.src=url;
    });
  }
  if(!valid(scope)){if(blob)URL.revokeObjectURL(url);throw Error("Account changed.");}
  const k=key(scope,id);
  urls.set(k,{url,expires:blob?Infinity:Date.now()+60000});
  // Bound live object URLs. IndexedDB remains the durable cache.
  while(urls.size>256){const first=urls.keys().next().value;revoke(urls.get(first));urls.delete(first);}
  return url;
}
export async function loadQuizImages(scope,bindings,context,{foreground=false,onImage=()=>{}}={}){
  if(!valid(scope))throw Error("Account changed.");
  if(!scope.revision){const links=await resolveImages(bindings,context);for(const [alias,url] of Object.entries(links))if(url)onImage(alias,url);return links;}
  const ids=[...new Set(Object.values(bindings||{}))],out={};
  const missing=ids.filter(id=>!peekQuizImages(scope,{[id]:id})[id]&&!flights.has(key(scope,id)));
  // Read persisted bytes before requesting any signed links. Only real
  // storage misses enter the authorization/signing batch.
  const local=new Map(missing.map(id=>[id,scope.persistImages===false?Promise.resolve(null):localImage(scope,id)]));
  let signing;
  const signed=id=>async()=>{
    if(!signing)signing=(async()=>{
      const absent=(await Promise.all(missing.map(async x=>[x,await local.get(x)]))).filter(([,blob])=>!blob).map(([x])=>x);
      if(!valid(scope))throw Error("Account changed.");
      return resolveImages(Object.fromEntries(absent.map(x=>[x,x])),context);
    })();
    const links=await signing;if(!links[id])throw Error("Diagram unavailable.");return links[id];
  };
  for(const id of missing){
    const k=key(scope,id);
    const task=slot(()=>image(scope,id,local.get(id),signed(id)),foreground).finally(()=>{if(flights.get(k)===task)flights.delete(k);});
    flights.set(k,task);
  }
  const settled=await Promise.allSettled(Object.entries(bindings||{}).map(async ([alias,id])=>{
    const existing=peekQuizImages(scope,{[id]:id})[id];
    const url=existing||await flights.get(key(scope,id));
    if(!url)throw Error("Diagram unavailable.");
    if(valid(scope)){out[alias]=url;onImage(alias,url);}
  }));
  if(settled.some(x=>x.status==="rejected")&&foreground)throw Error("Some diagrams could not be loaded. Retry the missing diagrams.");
  if(!valid(scope))throw Error("Account changed.");
  return out;
}
