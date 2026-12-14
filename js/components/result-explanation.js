import {getSession,getFirebaseServices} from "../firebase-client.js";
import {sheet} from "./ui.js";
import {renderChatMarkdown,typesetChatMarkdown} from "./ai-chat-markdown.js";
import {typeset} from "./math-content.js";

export function openResultExplanation(attemptId,offset=null){
  const before=getSession();
  const {node,close}=sheet({title:offset===null?"Explain my result":"Explain problem "+(offset+1),
    body:'<div role="status" class="math-content"></div><button type="button" class="button primary">Ask AI</button>'});
  const body=node.querySelector('[role="status"]'),button=node.querySelector(".primary");
  body.textContent=offset===null?"Send the released score summary to Mimo for an explanation.":"Send the released question and solution to Mimo for an explanation.";
  const end=()=>close();
  document.addEventListener("session-cleared",end,{once:true});
  document.addEventListener("ai-access-revoked",end,{once:true});
  node.addEventListener("close",()=>{
    document.removeEventListener("session-cleared",end);
    document.removeEventListener("ai-access-revoked",end);
  },{once:true});
  const active=()=>node.open&&before.epoch===getSession().epoch&&before.user?.uid===getSession().user?.uid;
  button.onclick=async()=>{
    button.remove();body.textContent="Preparing an explanation…";
    try{
      const services=await getFirebaseServices();
      if(!active())return;
      const call=services.functionsSDK.httpsCallable(services.functions,"mimoAiHub",{timeout:115000});
      const {data}=await call({action:"results.explain",attemptId,offset,requestId:crypto.randomUUID()});
      if(!active())return;
      body.replaceChildren();renderChatMarkdown(body,data.reply);
      await typesetChatMarkdown(body,typeset);
    }catch{if(active())body.textContent="An explanation is unavailable. Your marks are unchanged.";}
  };
}
