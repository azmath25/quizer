// Server-only, bounded, single-flight cache for immutable verified content.
// Authorization MUST precede every lookup. Never store authorization proofs.
export function createVerifiedCache({maxBytes=48*1024*1024,maxEntries=12,ttlMs=120000,now=Date.now}={}){
  const entries=new Map();let bytes=0;
  function remove(key,entry){
    if(entries.get(key)!==entry)return;
    entries.delete(key);bytes-=entry.size;
  }
  return Object.freeze({async get(key,size,load){
    if(!Number.isSafeInteger(size)||size<=0||size>maxBytes)return load();
    const time=now();
    for(const [k,e] of entries)if(!e.pending&&e.expires<=time)remove(k,e);
    const old=entries.get(key);
    if(old){entries.delete(key);entries.set(key,old);return old.promise;}
    for(const [k,e] of entries){
      if(bytes+size<=maxBytes&&entries.size<maxEntries)break;
      if(!e.pending)remove(k,e);
    }
    if(bytes+size>maxBytes||entries.size>=maxEntries)return load();
    const entry={size,pending:true,expires:0,promise:null};
    entries.set(key,entry);bytes+=size;
    entry.promise=Promise.resolve().then(load).then(value=>{
      entry.pending=false;entry.expires=now()+ttlMs;return value;
    },error=>{remove(key,entry);throw error;});
    return entry.promise;
  },stats:()=>({entries:entries.size,bytes})});
}
