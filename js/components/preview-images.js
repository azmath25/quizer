// The diagram's TeX reference remains stable regardless of the chosen file's name.
export function attachDiagramPicker(article,replace,onError){
  for(const target of article.querySelectorAll(".problem-image img,.missing-image[data-image-alias]")){
    const alias=(target.alt??target.dataset.imageAlias).trim();
    if(!alias||alias.length>180||["__proto__","constructor","prototype"].includes(alias))continue;
    const button=document.createElement("button"),label=document.createElement("span");
    button.type="button";button.className="preview-replace";
    label.textContent=target.tagName==="IMG"?"Replace image":"Choose image";
    button.setAttribute("aria-label",label.textContent+" · "+alias);
    target.replaceWith(button);
    button.append(target,label);
    button.onclick=event=>{
      event.stopPropagation();
      const input=document.createElement("input");
      input.type="file";input.accept="image/png,image/jpeg,image/webp,image/gif";
      input.onchange=async()=>{
        const file=input.files?.[0];
        if(!file||!button.isConnected||button.disabled)return;
        button.disabled=true;
        try{
          if(!input.accept.split(",").includes(file.type)||!file.size||file.size>4194304)
            throw Error("Choose a PNG, JPEG, WebP or GIF up to 4 MB.");
          const url=URL.createObjectURL(file);
          try{
            const probe=new Image();probe.src=url;await probe.decode();
          }catch{throw Error("This image cannot be opened. Choose another file.");}
          finally{URL.revokeObjectURL(url);}
          if(button.isConnected)await replace(alias,file);
        }catch(error){onError(error.message);}
        finally{button.disabled=false;}
      };
      input.click();
    };
  }
}

// Copy only the permitted fields. Server snapshots include immutable fields
// like gradingVersion, source and contentHash that must never be submitted.
export function privateDiagramCopy(row,assets,title){
  const c=row.content,g=row.grading;
  const bind=map=>Object.fromEntries(Object.entries(map||{}).map(([alias,id])=>[alias,assets.get(alias)??id]));
  for(const alias of assets.keys()){
    if(!Object.hasOwn(c.questionAssetBindings||{},alias)&&!Object.hasOwn(g.solutionAssetBindings||{},alias))
      throw Error("The diagram reference changed. Refresh this draft.");
  }
  return {
    metadata:{title:title.slice(0,200),bankVisibility:"private",tags:[]},
    content:{type:c.type,answerMode:c.answerMode,statementLatex:c.statementLatex,
      options:(c.options||[]).map(({id,textLatex})=>({id,textLatex})),
      defaultPoints:c.defaultPoints??row.points,questionAssetBindings:bind(c.questionAssetBindings)},
    grading:{correctOptionId:g.correctOptionId??null,acceptedAnswers:g.acceptedAnswers??[],
      tolerance:g.tolerance??0.000001,explanationLatex:g.explanationLatex??"",rubricLatex:g.rubricLatex??"",
      solutionAssetBindings:bind(g.solutionAssetBindings)}
  };
}
