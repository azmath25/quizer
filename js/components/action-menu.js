import {icon} from "./ui.js";

// Shared row actions: portal outside page stacking/transform contexts.
// No dependence on the parent page's overflow, positioning or scroll container.
let active=null;
const pending=new Map();
const labels={Rename:["edit","Renaming…"],Pin:["flag","Pinning…"],Unpin:["flag","Unpinning…"],Archive:["archive","Archiving…"],Restore:["restore","Restoring…"],Cancel:["close","Cancelling…"],Delete:["trash","Deleting…"],"Delete from list":["trash","Deleting…"],"Export conversation":["download","Exporting…"],Retry:["refresh","Retrying…"]};
export const actionMenuOpen=()=>!!active?.trigger.isConnected;
export const actionPending=key=>pending.has(key);
export function closeActionMenu({focus=false}={}){
  if(!active)return;
  const {trigger,panel,cleanup}=active;active=null;
  cleanup();panel.remove();trigger.setAttribute("aria-expanded","false");
  if(focus&&trigger.isConnected)trigger.focus();
}
export function rowActionMenu({key,label="Actions",actions,onError=()=>{}}){
  const root=document.createElement("span");root.className="q-row-action";
  const trigger=document.createElement("button");trigger.type="button";trigger.className="q-action-trigger";trigger.setAttribute("aria-label",label);trigger.setAttribute("aria-expanded","false");trigger.setAttribute("aria-haspopup","true");
  root.append(trigger);
  const paint=()=>{
    const state=pending.get(key);trigger.disabled=!!state;
    trigger.setAttribute("aria-busy",String(!!state));
    trigger.innerHTML=state?'<span class="q-mini-spinner" aria-hidden="true"></span><span class="q-action-progress"></span>':icon("more");
    if(state)trigger.querySelector(".q-action-progress").textContent=state;
  };
  paint();
  trigger.onclick=()=>{
    if(pending.has(key))return;
    if(active?.trigger===trigger){closeActionMenu();return;}
    closeActionMenu();
    const panel=document.createElement("div");panel.className="q-action-panel";panel.setAttribute("role","group");panel.setAttribute("aria-label",label);
    const reposition=()=>{
      if(!trigger.isConnected){closeActionMenu();return;}
      const r=trigger.getBoundingClientRect(),w=panel.offsetWidth,h=panel.offsetHeight,margin=8;
      if(r.bottom<0||r.top>innerHeight){closeActionMenu();return;}
      panel.style.left=Math.max(margin,Math.min(r.right-w,innerWidth-w-margin))+"px";
      panel.style.top=Math.max(margin,Math.min(r.bottom+4+h<=innerHeight-margin?r.bottom+4:r.top-h-4,innerHeight-h-margin))+"px";
    };
    for(const item of actions){
      const b=document.createElement("button");b.type="button";b.className=item.danger?"q-danger":"";
      const spec=labels[item.label]||["more","Working…"];
      b.innerHTML=icon(item.icon||spec[0]);const caption=document.createElement("span");caption.textContent=item.label;b.append(caption);
      b.onclick=async()=>{
        if(pending.has(key))return;
        if(item.confirm&&!window.confirm(item.confirm)){closeActionMenu({focus:true});return;}
        closeActionMenu();
        pending.set(key,item.progress||spec[1]);paint();
        try{await item.run();}catch(error){onError(error);}finally{pending.delete(key);paint();
          for(const other of document.querySelectorAll(".q-row-action"))if(other!==root&&other.dataset.actionKey===key)other.dispatchEvent(new Event("q-action-refresh"));
        }
      };
      panel.append(b);
    }
    root.dataset.actionKey=key;
    document.body.append(panel);trigger.setAttribute("aria-expanded","true");
    const outside=e=>{if(!panel.contains(e.target)&&!trigger.contains(e.target))closeActionMenu();};
    const escape=e=>{if(e.key==="Escape"){e.preventDefault();closeActionMenu({focus:true});}};
    const cleanup=()=>{document.removeEventListener("click",outside,true);document.removeEventListener("keydown",escape);window.removeEventListener("resize",reposition);window.removeEventListener("scroll",reposition,true);observer.disconnect();};
    const observer=new MutationObserver(()=>{if(!trigger.isConnected)closeActionMenu();});
    active={trigger,panel,cleanup};
    document.addEventListener("click",outside,true);document.addEventListener("keydown",escape);window.addEventListener("resize",reposition);window.addEventListener("scroll",reposition,true);
    observer.observe(document.body,{childList:true,subtree:true});reposition();
    panel.querySelector("button")?.focus({preventScroll:true});
  };
  root.dataset.actionKey=key;root.addEventListener("q-action-refresh",paint);
  return root;
}
