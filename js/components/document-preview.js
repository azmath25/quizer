// Never navigate to a file URL or delegate PDFs to a browser download handler.
const root=new URL("../../assets/pdfjs/",import.meta.url);
const create=(tag,text,cls)=>{
  const el=document.createElement(tag);
  if(text)el.textContent=text;
  if(cls)el.className=cls;
  return el;
};
export function mountDocumentPreview(container,file,initialPage=1){
  const frame=create("div",null,"document-sheet");
  const controls=create("div",null,"document-toolbar");
  const status=create("span","Loading preview…");
  status.setAttribute("role","status");
  controls.append(status);
  container.replaceChildren(controls,frame);
  let stopped=false,task,render,url;
  const dispose=()=>{
    if(stopped)return;
    stopped=true;
    observer.disconnect();
    document.removeEventListener("session-cleared",dispose);
    render?.cancel();
    void task?.destroy().catch(()=>{});
    if(url)URL.revokeObjectURL(url);
    frame.replaceChildren();
  };
  const observer=new MutationObserver(()=>{if(!frame.isConnected)dispose();});
  observer.observe(document.body,{subtree:true,childList:true});
  document.addEventListener("session-cleared",dispose);
  const failure=()=>{status.textContent="Preview unavailable. Check the original file.";};
  async function start(){
    if(file.type==="image/png"||file.type==="image/jpeg"||(!file.type&&/\.(png|jpe?g)$/i.test(file.name))){
      const img=create("img");
      img.alt="Original uploaded image";
      img.src=url=URL.createObjectURL(file);
      frame.append(img);
      await img.decode();
      controls.remove();
      return;
    }
    const [pdfjs,data]=await Promise.all([import(new URL("build/pdf.min.mjs",root).href),file.arrayBuffer()]);
    if(stopped)return;
    pdfjs.GlobalWorkerOptions.workerSrc=new URL("build/pdf.worker.min.mjs",root).href;
    task=pdfjs.getDocument({data,isEvalSupported:false,cMapUrl:root+"cmaps/",cMapPacked:true,
      standardFontDataUrl:root+"standard_fonts/",wasmUrl:root+"wasm/",iccUrl:root+"iccs/"});
    const pdf=await task.promise;
    if(stopped)return;
    let number=Math.max(1,Math.min(initialPage||1,pdf.numPages)),zoom=1,version=0;
    const button=(text,title,action)=>{
      const b=create("button",text,"mini-btn");
      b.type="button";b.title=title;b.setAttribute("aria-label",title);
      b.onclick=()=>{action();void show();};
      return b;
    };
    const previous=button("‹","Previous PDF page",()=>number--);
    const next=button("›","Next PDF page",()=>number++);
    const smaller=button("−","Zoom out",()=>zoom-=.25);
    const larger=button("+","Zoom in",()=>zoom+=.25);
    controls.replaceChildren(previous,status,next,smaller,larger);
    async function show(){
      const current=++version;
      render?.cancel();
      previous.disabled=number<=1;next.disabled=number>=pdf.numPages;
      smaller.disabled=zoom<=.75;larger.disabled=zoom>=3;
      status.textContent="Page "+number+" / "+pdf.numPages;
      frame.replaceChildren(create("p","Rendering…","ai-muted"));
      try{
        const page=await pdf.getPage(number);
        if(stopped||current!==version)return;
        const size=page.getViewport({scale:1});
        const scale=Math.min(Math.max(960,frame.clientWidth*2)*zoom/size.width,
          4096/Math.max(size.width,size.height),Math.sqrt(8000000/(size.width*size.height)));
        const viewport=page.getViewport({scale});
        const canvas=create("canvas");
        canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
        canvas.style.width=zoom*100+"%";
        canvas.setAttribute("aria-label","Original PDF page "+number);
        render=page.render({canvas,viewport});
        await render.promise;
        if(stopped||current!==version)return;
        frame.replaceChildren(canvas);
        frame.scrollTo(0,0);
        page.cleanup();
      }catch{if(!stopped&&current===version){frame.replaceChildren();failure();}}
    }
    await show();
  }
  void start().catch(()=>{if(!stopped)failure();});
  return dispose;
}
