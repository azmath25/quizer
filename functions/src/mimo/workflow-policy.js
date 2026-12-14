import {MimoTransportError} from "./client.js";

// A capability can use another published workflow with the same input and reply
// contract. No client-selected workflow, endpoint, credential or higher ceiling.
export function workflowPolicy(capability,base,raw=process.env.QUIZER_MIMO_POLICIES){
  const invalid=()=>{throw new MimoTransportError("MIMO_NOT_CONFIGURED");};
  let table={};
  if(raw){
    try{table=JSON.parse(raw);}catch{invalid();}
    if(!table||typeof table!=="object"||Array.isArray(table))invalid();
  }
  const row=Object.hasOwn(table,capability)?table[capability]:{};
  if(!row||typeof row!=="object"||Array.isArray(row)||
     Object.keys(row).some(k=>!["workflowId","version","maxMicrousd"].includes(k))||
     Object.hasOwn(row,"workflowId")!==Object.hasOwn(row,"version"))invalid();
  const {workflowId=base.workflowId,version=base.version,maxMicrousd=Math.round(base.costLimitUsd*1e6)}=row;
  if(typeof workflowId!=="string"||!/^[-\w]{1,64}$/.test(workflowId)||!Number.isSafeInteger(version)||
    version<1||version>2147483647||!Number.isSafeInteger(maxMicrousd)||maxMicrousd<1||
    maxMicrousd>Math.round(base.costLimitUsd*1e6))invalid();
  return {workflowId,version,costLimitUsd:maxMicrousd/1e6};
}
