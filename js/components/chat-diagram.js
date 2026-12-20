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
  const zoom=document.createElement("button");
  zoom.type="button";zoom.className="mini-btn";zoom.textContent="Expand";
  zoom.onclick=()=>{
    const dialog=document.createElement("dialog"),close=document.createElement("button");
    close.type="button";close.className="mini-btn";close.textContent="Close";
    close.onclick=()=>dialog.close();
    dialog.style.cssText="width:min(96vw,1100px);max-width:96vw;padding:10px;border:0;border-radius:12px";
    const img=document.createElement("img");img.src=canvas.toDataURL("image/png");img.alt=d.caption;
    img.style.cssText="display:block;width:100%;max-height:80dvh;object-fit:contain";
    dialog.append(close,img);document.body.append(dialog);
    dialog.onclose=()=>dialog.remove();dialog.showModal();
  };
  const caption=document.createElement("figcaption");
  caption.textContent=d.caption;
  const save=document.createElement("button");
  save.type="button";save.className="mini-btn";save.textContent="Download PNG";
  save.onclick=()=>canvas.toBlob(blob=>{
    if(!blob)return;
    const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="diagram.png";
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  },"image/png");
  figure.append(canvas,caption,zoom,save);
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
  if(/^\/(?:draw|diagram)\s+\S/.test(t))return true;
  if(t.startsWith("/")||/quiz|sual|problem|question|izah|explain|solve|həll|necə|how (?:to|do|can)|don['’]t|do not|çəkmə|çəkməy|çizmə|without (?:a )?(?:diagram|drawing)/u.test(t))return false;
  if(/^(?:(?:can|could|would|will) you )?(?:please )?(?:draw|sketch|plot|illustrate|graph(?! theory)|visuali[sz]e)\s+/.test(t))return true;
  const geometry=/(?:triangle|circle|square|polygon|rectangle|ellipse|parabola|diagram|figure|graph|image|şək[iı]l|şəkl|sekil|fiqur|qrafik|diaqram|bucaq|bucağ|bucag|çevrə|cevre|dairə|daire|kvadrat|prizma|üçgen|çember|şekil|tikz|təsvir|koordinat|kəsişən|paralel|düz xətt|parça|vektor|trapes|romb|kub|konus|silindr|piramida|ellips|hiperbol|funksiya|[xy]\s*=)/u;
  return geometry.test(t)&&
    /(?:^|[\s,:])(?:generate|create|render|make|draw|sketch|plot|çək|çek|cek|çiz|ciz|qur|yarat|hazırla|göstər|düzəlt|oluştur|təsvir et)(?:in|ın|un|ün|ə bilərsən(?:iz)?|ərsən(?:iz)?|sən|irsən)?(?=$|[\s.,!?:])/u.test(t);
}
export const drawingFormat='Draw the requested mathematical figure. Return only JSON {"schema":"quizer.diagram.v1","caption":"short caption in user language","shapes":[["line",100,250,700,250],["circle",400,250,130],["label",380,240,"O"]]}. Example syntax only. Use 1-100 shapes, only line x1 y1 x2 y2, circle cx cy radius and label x y text (32 chars max). Canvas x=0..800 y=0..500 increases downward. Fit every circle and label inside with margin. Reserve 24px-high text boxes, keep them clear of strokes and each other, offset labels outward. Compute positions to satisfy angles, incidence, tangency and scale. Verify before returning. Choose suitable dimensions, radii and coordinates when unspecified. Never ask for optional measurements. Return the diagram now.';

// Only infer missing dimensions for simple, fully recognized constructions.
export function simpleDrawing(text,random=false){
  const precise=coordinateCircles(text);
  if(precise)return precise;
  const t=text.trim().toLowerCase().replaceAll("i\u0307","i").replace(/^\/draw\s+/,"")
    .replace(/[.!?]+$/,"").replace(/^(?:please |mənə |bir dənə )/,"")
    .replace(/^(?:draw|sketch|plot|çək|çiz|generate|create)\s+/,"")
    .replace(/\s+(?:çək|çəkin|çiz|yarat|qur|göstər)$/,"").replace(/^(a |an |bir )/,"").trim();
  const result=(caption,shapes)=>({schema:"quizer.diagram.v1",caption,shapes});
  const range=(a,b)=>Math.floor(a+Math.random()*(b-a+1));
  const pair=t.match(/^(?:iki|two|2) (?:(?:bir-birinə |birbirinə )?(?:xaricdən |externally )?(toxunan|təmas edən|tangent|touching) )?(çevrə|çevrəni|dairə|circles)$/);
  if(pair){
    const r=random?range(105,175):160,s=random?range(85,165):120;
    const gap=pair[1]?0:48,x=400-r-s-gap/2;
    const caption=pair[2]==="circles"?(gap?"Two circles":"Two tangent circles"):(gap?"İki çevrə":"İki toxunan çevrə");
    return result(caption,[["circle",x+r,250,r],["circle",x+2*r+s+gap,250,s]]);
  }
  if(/^(circle|çevrə|dairə)$/.test(t))return result(t,[["circle",400,250,random?range(100,200):175]]);
  const sides=new Map([["triangle",3],["üçbucaq",3],["square",4],["kvadrat",4],["pentagon",5],["beşbucaq",5],["hexagon",6],["altıbucaq",6]]);
  const n=sides.get(t);
  if(!n)return null;
  const r=random?range(140,210):205;
  const points=Array.from({length:n},(_,i)=>{
    const a=Math.PI*(2*i/n-.5+(n%2?0:1/n));
    return [400+r*Math.cos(a),250+r*Math.sin(a)];
  });
  return result(t,points.map((p,i)=>["line",...p,...points[(i+1)%n]]));
}

export function diagramReply(text){
  if(typeof text!=="string"||text.length>16000)return null;
  const raw=text.trim(),direct=parseDiagram(raw);
  if(direct)return direct;
  const blocks=[...raw.matchAll(/\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}/gi)];
  if(blocks.length===1)return parseDiagram(blocks[0][1]);
  const start=raw.indexOf("{");
  return start>=0?parseDiagram(raw.slice(start,raw.lastIndexOf("}")+1)):null;
}

export function drawingFollowup(prompt,messages){
  if(!/^(random|any|any size|istənilən|fərqi yoxdur|özün seç|təsadüfi|yenidən çək)[.! ]*$/iu.test(prompt))return "";
  for(const row of messages.slice(-6).reverse()){
    if(row.role!=="user")continue;
    if(drawingRequest(row.content))return row.content;
    if(!/^(random|any|istənilən|fərqi yoxdur|özün seç|təsadüfi|yenidən çək)[.! ]*$/iu.test(row.content))break;
  }
  return "";
}

// Transform world coordinates once, with the same scale on both axes.
export function coordinateCircles(text){
  const t=text.toLowerCase().replaceAll("i\u0307","i").replaceAll("−","-").replace(/[()]/g," ").trim();
  const [centres,radii,...extra]=t.split(/(?:radius(?:karl|lar[ıi]?|es)?|radii)(?=\s)/u);
  if(!radii||extra.length||!/(?:mərkəzləri|centers|centres)/u.test(centres)||!/(?:çevrə|dairə|circles)/u.test(t))return null;
  const pairs=[...centres.matchAll(/([+-]?\d+(?:\.\d+)?)\s*[,;]\s*([+-]?\d+(?:\.\d+)?)/g)];
  const sizes=radii.match(/[+-]?\d+(?:\.\d+)?/g);
  if(!pairs.length||pairs.length!==sizes?.length||pairs.length>8)return null;
  const words=t.replace(/[+-]?\d+(?:\.\d+)?/g," ").split(/[\s,;:.!?/]+/).filter(Boolean);
  const allowed="mərkəzləri centers centres at with and olan və isə radiusları müvafiq olaraq radiuskarl radiuslari radiuslar radius radii radiuses bir iki üç dörd beş altı yeddi səkkiz one two three four five six seven eight circles çevrə dairə çək çəkin göstər draw sketch plot please".split(" ");
  if(words.some(w=>!allowed.includes(w)))return null;
  const circles=pairs.map(([,x,y],i)=>({x:+x,y:+y,r:+sizes[i]}));
  if(circles.some(({x,y,r})=>!(r>0)||Math.max(Math.abs(x),Math.abs(y),r)>1e9))return null;
  const left=Math.min(...circles.map(c=>c.x-c.r)),right=Math.max(...circles.map(c=>c.x+c.r));
  const bottom=Math.min(...circles.map(c=>c.y-c.r)),top=Math.max(...circles.map(c=>c.y+c.r));
  const scale=Math.min(720/(right-left),420/(top-bottom));
  if(!Number.isFinite(scale)||circles.some(c=>c.r*scale<1))return null;
  const shapes=[],labels=[];
  for(const {x,y,r} of circles){
    const X=400+(x-(left+right)/2)*scale,Y=250-(y-(top+bottom)/2)*scale;
    shapes.push(["circle",X,Y,r*scale]);
    if(r*scale>56)labels.push(["label",X,Y+8,"("+x+", "+y+")"]);
  }
  return parseDiagram(JSON.stringify({schema:"quizer.diagram.v1",shapes:[...shapes,...labels],
    caption:circles.map(c=>"("+c.x+", "+c.y+") · r = "+c.r).join("   |   ")}));
}
