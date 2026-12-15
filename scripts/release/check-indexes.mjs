import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";

const fields=index=>JSON.stringify(index.fields.filter(f=>f.fieldPath!=="__name__")
  .map(f=>[f.fieldPath,f.order||f.arrayConfig]));
export function missingIndexes(live,required){
  return required.filter(i=>i.collectionGroup.startsWith("mimo")&&!live.some(v=>
    (v.collectionGroup===i.collectionGroup||v.name?.includes("/collectionGroups/"+i.collectionGroup+"/"))&&
    (v.queryScope||"COLLECTION")===(i.queryScope||"COLLECTION")&&fields(i)===fields(v)&&v.state==="READY"));
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const required=JSON.parse(readFileSync(new URL("../../firebase/firestore.indexes.json",import.meta.url))).indexes;
  const live=JSON.parse(readFileSync(0,"utf8"));
  const missing=missingIndexes(live,required);
  for(const i of missing)console.error("Index missing or building",i.collectionGroup,fields(i));
  if(missing.length)process.exitCode=1;
  else console.log("QUIZER_MIMO_INDEXES_READY");
}
