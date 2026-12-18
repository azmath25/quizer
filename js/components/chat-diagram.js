// Treat drawings as data. Never interpret model-supplied HTML, SVG or code.
const bounds=[800,500];
const point=(x,y)=>[x,y].every((v,i)=>Number.isFinite(v)&&v>=0&&v<=bounds[i]);
const label=(v,n)=>typeof v==="string"&&v.trim()&&v.length<=n&&!/[<>\u0000-\u001f]/.test(v);
export function parseDiagram(text){
  if(typeof text!=="string"||text.length>14000||!text.trimStart().startsWith("{"))return null;
  let d;
  try{d=JSON.parse(text);}catch{return null;}
  if(d?.schema!=="quizer.diagram.v1"||!label(d.caption,400)||!Array.isArray(d.shapes)||
    !d.shapes.length||d.shapes.length>100)return null;
  let lines=0;
  for(const shape of d.shapes){
    if(!Array.isArray(shape))return null;
    const [type,x,y,a,b]=shape;
    if(!point(x,y))return null;
    if(type==="label"&&shape.length===4&&label(a,32))continue;
    if(type==="line"&&shape.length===5&&point(a,b)&&(x!==a||y!==b)){lines++;continue;}
    if(type==="circle"&&shape.length===4&&Number.isFinite(a)&&a>0&&
      point(x-a,y-a)&&point(x+a,y+a)){lines++;continue;}
    return null;
  }
  return lines?d:null;
}

export function chatDiagram(d,attach){
  const figure=document.createElement("figure"),canvas=document.createElement("canvas");
  figure.style.margin="0";
  canvas.width=1680;canvas.height=1080;
  canvas.style.cssText="display:block;width:100%;max-width:840px;height:auto";
  canvas.setAttribute("role","img");canvas.setAttribute("aria-label",d.caption);
  const ctx=canvas.getContext("2d");
  ctx.scale(2,2);ctx.fillStyle="#fff";ctx.fillRect(0,0,840,540);ctx.translate(20,20);
  ctx.strokeStyle="#153958";ctx.lineWidth=3;ctx.lineCap="round";
  ctx.font="24px sans-serif";ctx.fillStyle="#10304c";ctx.textBaseline="middle";
  for(const [kind,x,y,a,b] of d.shapes){
    if(kind==="label"){
      const w=Math.min(800,ctx.measureText(a).width);
      ctx.fillText(a,Math.max(0,Math.min(x-w/2,800-w)),y,800);continue;
    }
    ctx.beginPath();
    if(kind==="circle")ctx.arc(x,y,a,0,2*Math.PI);
    else{ctx.moveTo(x,y);ctx.lineTo(a,b);}
    ctx.stroke();
  }
  const caption=document.createElement("figcaption");
  caption.textContent=d.caption;
  const save=document.createElement("button");
  save.type="button";save.className="mini-btn";save.textContent="Download PNG";
  save.onclick=()=>canvas.toBlob(blob=>{
    if(!blob)return;
    const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="diagram.png";
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  },"image/png");
  figure.append(canvas,caption,save);
  if(attach){
    const reuse=document.createElement("button");
    reuse.type="button";reuse.className="mini-btn";reuse.textContent="Use in draft";
    reuse.onclick=()=>canvas.toBlob(blob=>{
      if(blob&&reuse.isConnected)attach(new File([blob],"diagram.png",{type:"image/png"}));
    },"image/png");
    figure.append(reuse);
  }
  return figure;
}

export function drawingRequest(text){
  const t=text.trim().toLowerCase().replaceAll("i\u0307","i");
  if(/^\/draw\s+\S/.test(t))return true;
  if(/quiz|sual|problem|question|izah|explain|solve|həll|necə|how to|don't|do not|çəkmə/u.test(t))return false;
  return /^(?:please |can you |could you )?(?:draw|sketch|plot|illustrate)\s+/.test(t)||
    /(?:diagram|figure|graph|image|şək[iı]l|şəkl|sekil|fiqur|qrafik|diaqram|üçbucaq|üçbucağ|çevrə|dairə|kvadrat|prizma|üçgen|çember|şekil|tikz)/u.test(t)&&
    /(?:^|\s)(?:generate|create|render|make|çək|çek|cek|çiz|ciz|qur|yarat|hazırla|göstər|düzəlt|oluştur)(?:in|ın|un|ün)?(?:$|[\s.,!?])/u.test(t);
}
export const drawingFormat='Draw the requested mathematical figure. Return only JSON {"schema":"quizer.diagram.v1","caption":"short caption in user language","shapes":[["line",100,250,700,250],["circle",400,250,130],["label",380,240,"O"]]}. Example syntax only. Use 1-100 shapes, only line x1 y1 x2 y2, circle cx cy radius and label x y text (32 chars max). Canvas x=0..800 y=0..500 increases downward. Fit every circle and label inside with margin. Compute positions to satisfy angles, incidence, tangency and scale. Verify before returning. If ambiguous ask one short question instead.';
