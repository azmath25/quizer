// Offline only. Join an approved task's receipts to an export of Mimo /v1/usage.
// Never include provider IDs, project IDs, prompts or run identifiers in output.
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";

const integer=n=>Number.isSafeInteger(n)&&n>=0;
const bad=()=>{throw Error("Invalid or conflicting usage export");};
function costMicros(value){
  const match=typeof value==="string"&&value.match(/^(\d{1,8})(?:\.(\d{1,6}))?$/);
  if(!match)bad();
  return Number(match[1])*1e6+Number((match[2]||"").padEnd(6,"0"));
}

export function quizUsage({projectId,receipts,pages}){
  if(typeof projectId!=="string"||!projectId||!Array.isArray(receipts)||!receipts.length||
     receipts.length>100||!Array.isArray(pages))bad();
  const byRun=new Map(),byRequest=new Map();
  // Sum attributed reads only, after overlap removal. Never deduct savings
  // from the recorded cost, which already uses the cached rate.
  const cache={reportedCalls:0,hits:0,reportedInput:0,readTokens:0,unpricedHits:0};
  let savingsNanoUsd=0n;
  const batches=receipts.map((r,i)=>{
    if(r.call!==i+1||!integer(r.maxMicros)||r.maxMicros>50000||!r.maxMicros)bad();
    if(r.result?.accepted!=null&&!integer(r.result.accepted))bad();
    const elapsedMs=integer(r.createdAt)&&integer(r.settledAt)&&r.settledAt>=r.createdAt?r.settledAt-r.createdAt:null;
    const row={call:r.call,elapsedMs,reservedMicros:r.maxMicros,accepted:r.result?.accepted??null,
      modelCalls:0,unknown:0,input:0,cachedInput:0,output:0,recordedMicros:0};
    const id=r.usageRunId||r.runId;
    if(id){
      if(typeof id!=="string"||byRun.has(id))bad();
      byRun.set(id,row);
    }
    return row;
  });
  for(const page of pages){
    if(!Array.isArray(page.calls))bad();
    for(const c of page.calls){
      const b=byRun.get(c.run_id);
      if(!b||c.project_id!==projectId)continue;
      const id=c.provider_request_id;
      if(typeof id!=="string"||!id){b.unknown++;continue;}
      const signature=JSON.stringify([c.run_id,c.node_id,c.model_id,c.input_tokens,c.cached_input_tokens,
        c.output_tokens,c.cost_usd,c.cost_basis,c.cache_reported,c.estimated_cache_read_savings_usd]);
      if(byRequest.has(id)){
        if(byRequest.get(id)!==signature)bad();
        continue;
      }
      byRequest.set(id,signature);
      b.modelCalls++;
      if(!c.cost_basis||c.cost_basis==="unknown"||c.cost_usd==null){b.unknown++;continue;}
      if(![c.input_tokens,c.cached_input_tokens,c.output_tokens].every(integer)||c.cached_input_tokens>c.input_tokens)bad();
      b.input+=c.input_tokens;
      b.cachedInput+=c.cached_input_tokens;
      b.output+=c.output_tokens;
      b.recordedMicros+=costMicros(c.cost_usd);
      if(c.cache_reported!=null&&typeof c.cache_reported!=="boolean")bad();
      // Older exports cannot distinguish an absent counter from zero.
      if(c.cache_reported!==true||!c.input_tokens)continue;
      cache.reportedCalls++;
      cache.reportedInput+=c.input_tokens;
      cache.readTokens+=c.cached_input_tokens;
      if(!c.cached_input_tokens)continue;
      cache.hits++;
      const saving=c.estimated_cache_read_savings_usd;
      if(saving==null){cache.unpricedHits++;continue;}
      if(typeof saving!=="string"||!/^\d{1,8}\.\d{9}$/.test(saving))bad();
      savingsNanoUsd+=BigInt(saving.replace(".",""));
    }
  }
  const totals={};
  for(const key of ["reservedMicros","recordedMicros","input","cachedInput","output","modelCalls","unknown"]){
    totals[key]=batches.reduce((n,b)=>n+b[key],0);
    if(!integer(totals[key]))bad();
  }
  cache.hitRate=cache.reportedCalls?cache.hits/cache.reportedCalls:null;
  cache.readShare=cache.reportedInput?cache.readTokens/cache.reportedInput:null;
  const digits=savingsNanoUsd.toString().padStart(10,"0");
  cache.estimatedReadSavingsUsd=cache.reportedCalls&&!cache.unpricedHits?
    digits.slice(0,-9)+"."+digits.slice(-9):null;
  return {batches,totals,cache,missing:batches.filter(b=>!b.modelCalls).map(b=>b.call),
    aboveCap:batches.filter(b=>b.recordedMicros>b.reservedMicros).map(b=>b.call)};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const report=quizUsage(JSON.parse(readFileSync(0,"utf8")));
    console.log(JSON.stringify(report,null,2));
    if(report.missing.length||report.totals.unknown||report.aboveCap.length)process.exitCode=2;
  }catch{
    console.error("Invalid usage export. Supply one task and its Mimo usage pages.");
    process.exitCode=1;
  }
}
