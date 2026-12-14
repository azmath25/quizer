import {registry} from "./capabilities.js";
import {MIMO_CHAT_CONFIG} from "./teacher-chat.js";

const modes=Object.keys(registry).filter(id=>!["document.discuss","image.understand"].includes(id));
const rule=`Classify the user's request. Return exactly one JSON object. Do not solve the request.
For normal chat choose {"action":"workflow","capability":"ID"} from ${modes.join(", ")}.
For a saved quiz choose ONE of these shapes. Use the exact existing title or "" for the linked draft.
For multiple changes, adding questions, changing solutions, points, answers, removing or moving items, changing settings or editing by meaning, use {"action":"plan","title":"...","numbers":[1,3]}. Use [] to read the whole draft.
{"action":"link","title":"..."}
{"action":"rename","title":"...","newTitle":"..."}
{"action":"replace","title":"...","number":3,"before":"exact text","after":"replacement text"}
{"action":"image","title":"...","number":3}
number is the one-based question position. Only choose edits explicitly requested by the user.
Never return database IDs, commands or URLs. For ambiguous requests use chat.general.`;
const binding=Object.freeze({...MIMO_CHAT_CONFIG,id:"chat.route",execution:"interactive",costLimitUsd:0.003});

export function parseRoute(text,fail){
  const reject=()=>fail("MIMO_INVALID_RESPONSE");
  let value;
  try{value=JSON.parse(text);}catch{return reject();}
  const keys=new Map([["plan",["title","numbers"]],["workflow",["capability"]],["link",["title"]],["rename",["title","newTitle"]],
    ["replace",["title","number","before","after"]],["image",["title","number"]]]).get(value?.action);
  if(!keys||Object.keys(value).length!==keys.length+1||!keys.every(k=>Object.hasOwn(value,k)))return reject();
  if(value.action==="workflow")return modes.includes(value.capability)?value:reject();
  for(const k of keys){
    const v=value[k];
    if(k==="numbers"){
      if(!Array.isArray(v)||v.length>100||v.some(n=>!Number.isInteger(n)||n<1||n>100))return reject();
    }else if(k==="number"){
      if(!Number.isInteger(v)||v<1||v>100)return reject();
    }else if(typeof v!=="string"||v.length>(k==="before"||k==="after"?1200:160)||
      (k!=="title"&&!v.trim())||v.includes("\0"))return reject();
  }
  return value;
}
export async function routeTurn(auth,data,send,fail){
  if(typeof data.message!=="string"||!data.message.trim()||data.message.length>3000||
    typeof data.requestId!=="string"||!/^[-a-zA-Z0-9_]{16,90}$/.test(data.requestId))fail("INVALID_FIELDS");
  const result=await send({auth,data:{requestId:"route_"+data.requestId,message:rule,context:JSON.stringify({request:data.message})}},binding);
  return parseRoute(result.reply,fail);
}
