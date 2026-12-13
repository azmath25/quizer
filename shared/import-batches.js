const ID=/^[A-Za-z0-9_-]{1,128}$/;
const bytes=(value)=>new TextEncoder().encode(value).byteLength;
const ENVELOPE={apiVersion:2,action:"importProblemBatch",requestId:"x".repeat(36),
  jobId:"x".repeat(128)};
export function planImportBatches(records,{
  maxItems=20,maxBytes=650000,
}={}){
  if(!Array.isArray(records)||records.length<1||records.length>500 ||
    !Number.isInteger(maxItems)||maxItems<1||maxItems>20 ||
    !Number.isInteger(maxBytes)||maxBytes<4000||maxBytes>1000000)
    throw Error("Invalid bounded import plan.");
  const keys=new Set(),batches=[];let chunk=[];
  const fits=(values)=>bytes(JSON.stringify({...ENVELOPE,records:values}))<=maxBytes;
  for(const record of records){
    if(!ID.test(record?.importItemKey)||keys.has(record.importItemKey))
      throw Error("Duplicate or invalid import item key.");
    keys.add(record.importItemKey);
    if(!fits([record]))
      throw Error("One problem exceeds the safe import request size.");
    if(chunk.length && (chunk.length>=maxItems || !fits([...chunk,record]))){
      batches.push(chunk);
      chunk=[];
    }
    chunk.push(record);
  }
  if(chunk.length)batches.push(chunk);
  return batches;
}
