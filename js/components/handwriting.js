// Student responses stay as vector ink. Authors can attach a drawing as a PNG.
const PREFIX="ink:v1:", alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const W=1000,H=600,LIMIT=9800;
const enc=n=>alphabet[(n>>6)&63]+alphabet[n&63];
const dec=(s,i)=>alphabet.indexOf(s[i])*64+alphabet.indexOf(s[i+1]);
function decode(value){
  if(typeof value!=="string"||!value.startsWith(PREFIX)||value.length>10000)return null;
  const payload=value.slice(PREFIX.length);
  if(!payload||!/^[A-Za-z0-9_.-]+$/.test(payload))return null;
  const strokes=[];
  for(const s of payload.split(".")){
    if(!s.length||s.length%4)return null;
    const stroke=[];
    for(let i=0;i<s.length;i+=4){
      const x=dec(s,i),y=dec(s,i+2);
      if(x<0||x>W||y<0||y>H)return null;
      stroke.push([x,y]);
    }
    strokes.push(stroke);
  }
  return strokes;
}
const encode=strokes=>strokes.length?PREFIX+strokes.map(s=>s.map(([x,y])=>enc(x)+enc(y)).join("")).join("."):"";
export function handwritingHTML(value){
  const strokes=decode(value);
  if(!strokes)return null;
  const paths=strokes.map(s=>'<path d="M'+s.map(p=>p.join(" ")).join(" L")+(s.length===1?' l0.1 0.1':'')+'"/>').join("");
  return '<svg role="img" aria-label="Handwritten response" viewBox="0 0 1000 600" style="display:block;width:100%;max-width:720px;height:auto;background:#fff;border:1px solid #bbb;border-radius:8px" xmlns="http://www.w3.org/2000/svg"><g fill="none" stroke="#183b59" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round">'+paths+'</g></svg>';
}
export function mountHandwriting(input,{value="",manual,onChange,onSave,attemptId,itemId,uid,author=false}){
  const area=input.closest(".answer-area");
  if(!area)return;
  const saved=decode(value);
  const key="quizer.ink.scratch."+uid+"."+attemptId+"."+itemId;
  let strokes=saved||[], inkMode=!!saved, pointer=null, previous=null, used=encode(strokes).length;
  if(!manual&&!author)try{strokes=decode(sessionStorage.getItem(key))||[];used=encode(strokes).length;}catch{}
  const button=(text)=>{const b=document.createElement("button");b.type="button";b.className="button secondary small";b.textContent=text;return b;};
  const toggle=button(manual?"Handwrite answer":"Handwriting scratchpad"),undo=button("Undo"),clear=button("Clear"),save=button("Save handwriting");
  const controls=document.createElement("div");controls.className="actions";controls.append(toggle);
  const pad=document.createElement("div");pad.className="handwriting-workspace";pad.hidden=true;
  const canvas=document.createElement("canvas");canvas.width=W;canvas.height=H;
  canvas.tabIndex=0;
  canvas.setAttribute("aria-label",manual?"Write your submitted answer":"Handwriting scratchpad");
  canvas.style.cssText="display:block;width:100%;max-width:850px;height:auto;background:white;border:1px solid #bbb;border-radius:8px;touch-action:none;cursor:crosshair";
  const actions=document.createElement("div");actions.className="actions";actions.append(undo,clear);if(manual)actions.append(save);
  const note=document.createElement("p");note.className="muted small";
  const normalNote=author?"This drawing will be attached to this question as an image.":manual?"Use a finger, stylus or mouse. Your drawing is submitted for teacher marking, including for short-answer questions.":"Scratch work only. Enter the final answer in the text field for automatic grading.";
  note.textContent=normalNote;pad.append(canvas,actions,note);area.append(controls,pad);
  const ctx=canvas.getContext("2d");if(!ctx){controls.remove();pad.remove();return;}
  function line(a,b){ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(b[0]+(a===b ? 0.1 : 0),b[1]+(a===b ? 0.1 : 0));ctx.stroke();}
  function render(){ctx.clearRect(0,0,W,H);ctx.lineWidth=3.5;ctx.lineCap=ctx.lineJoin="round";ctx.strokeStyle="#183b59";for(const s of strokes){if(s.length===1)line(s[0],s[0]);else for(let i=1;i<s.length;i++)line(s[i-1],s[i]);}}
  function persist(){const encoded=encode(strokes);used=encoded.length;if(manual&&inkMode){onChange(encoded);}else if(author)onChange?.(encoded);else if(!manual)try{sessionStorage.setItem(key,encoded);}catch{}}
  function visibility(){pad.hidden=!inkMode;toggle.textContent=author?(inkMode?"Hide drawing":"Handwrite or draw"):manual?(inkMode?"Type answer":"Handwrite answer"):(inkMode?"Hide scratchpad":"Handwriting scratchpad");toggle.setAttribute("aria-expanded",String(inkMode));if(manual){input.hidden=inkMode;input.disabled=inkMode;}if(inkMode)render();}
  toggle.onclick=()=>{
    if(manual){
      if(inkMode&&strokes.length&&!confirm("Replace the handwritten answer with a typed answer?"))return;
      if(!inkMode&&input.value.trim()&&!confirm("Replace the typed answer with handwriting?"))return;
      const opening=!inkMode;strokes=[];used=0;input.value="";inkMode=opening;onChange("");
      if(opening)try{const old=decode(sessionStorage.getItem(key));if(old?.length){strokes=old;persist();sessionStorage.removeItem(key);}}catch{}
    }else inkMode=!inkMode;
    visibility();
  };
  function point(e){const r=canvas.getBoundingClientRect();return [Math.max(0,Math.min(W,Math.round((e.clientX-r.left)*W/r.width))),Math.max(0,Math.min(H,Math.round((e.clientY-r.top)*H/r.height)))];}
  canvas.addEventListener("pointerdown",e=>{
    if(pointer!==null||(e.pointerType==="mouse"&&e.button!==0)||used+8>LIMIT)return;
    e.preventDefault();pointer=e.pointerId;canvas.setPointerCapture(pointer);
    previous=point(e);strokes.push([previous]);used+=5;line(previous,previous);
  });
  canvas.addEventListener("pointermove",e=>{
    if(pointer!==e.pointerId||!previous)return;
    const p=point(e);if(Math.hypot(p[0]-previous[0],p[1]-previous[1])<4)return;
    if(used+4>LIMIT){note.textContent="Drawing limit reached. Undo or clear to add more.";return;}
    strokes.at(-1).push(p);used+=4;line(previous,p);previous=p;
  });
  function finish(e){if(pointer===null||(e.pointerId!==undefined&&e.pointerId!==pointer))return;pointer=null;previous=null;persist();}
  canvas.addEventListener("quizer-finish-ink",finish);
  for(const type of ["touchstart","touchmove","touchend","touchcancel"])canvas.addEventListener(type,e=>e.stopPropagation(),{passive:true});
  canvas.addEventListener("pointerup",finish);canvas.addEventListener("pointercancel",finish);canvas.addEventListener("lostpointercapture",finish);
  save.onclick=async()=>{finish({});if(!strokes.length)return;persist();save.disabled=true;note.textContent="Saving handwriting…";try{await onSave?.();note.textContent="Handwriting saved.";}catch(error){note.textContent=error?.message||"Not saved. Retry.";}finally{save.disabled=false;}};
  undo.onclick=()=>{if(pointer!==null)return;strokes.pop();render();persist();note.textContent=normalNote;};
  clear.onclick=()=>{if(pointer!==null)return;strokes=[];render();persist();note.textContent=normalNote;};
  if(saved)input.value="";
  visibility();
  if(author){
    canvas.setAttribute("aria-label","Handwrite this question");
    return {
      get hasInk(){return strokes.length>0;},
      async file(name){
        finish({});
        if(!strokes.length)return null;
        const paper=document.createElement("canvas");
        paper.width=W;paper.height=H;
        const pen=paper.getContext("2d");
        pen.fillStyle="white";pen.fillRect(0,0,W,H);pen.drawImage(canvas,0,0);
        const blob=await new Promise(resolve=>paper.toBlob(resolve,"image/png"));
        if(!blob)throw Error("Could not save the drawing.");
        return new File([blob],name,{type:"image/png"});
      }
    };
  }
}
