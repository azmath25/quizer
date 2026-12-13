// Q15. Load only pinned question assets, using the same draft authorization as the editor.
export async function assembleQuiz(data,{auth,dispatch,db,bucket}){
  const {quizId,draftVersion}=data;
  const reject=()=>{throw Error("Invalid draft export");};
  if(Object.keys(data).length!==2||typeof quizId!=="string"||!/^[-\w]{1,128}$/.test(quizId)||
     !Number.isSafeInteger(draftVersion)||draftVersion<1)reject();
  const read=async(action,extra={})=>(await dispatch(auth,{apiVersion:2,action,quizId,...extra})).data;
  const {draft,questions}=await read("getQuizDraft",{includeContent:true});
  const ids=draft.itemOrder;
  if(draft.version!==draftVersion||!ids.length||ids.length>100)reject();
  const rows=questions||[];
  if(!questions)for(let i=0;i<ids.length;i+=20)
    rows.push(...(await read("getQuizDraftItems",{itemIds:ids.slice(i,i+20)})).items);
  if(rows.length!==ids.length||rows.some((r,i)=>r.itemId!==ids[i]))reject();
  const assets=[...new Set(rows.flatMap(r=>Object.values(r.content.questionAssetBindings||{})))];
  if(assets.length>100||assets.some(id=>typeof id!=="string"||!/^[-\w]{1,128}$/.test(id)))reject();
  const names=new Map(),images={};
  if(assets.length){
    const refs=await db.getAll(...assets.map(id=>db.doc("assets/"+id)));
    let bytes=0;
    for(let i=0;i<refs.length;i+=4){
      await Promise.all(refs.slice(i,i+4).map(async(snap,k)=>{
        const row=snap.data();
        if(row?.kind!=="image"||row.status!=="ready"||!row.storagePath||row.storagePath.startsWith("published-bundles/")||
          !row.generation||!Number.isInteger(row.sizeBytes)||row.sizeBytes<1||row.sizeBytes>4000000||
          (bytes+=row.sizeBytes)>8500000||!["image/png","image/jpeg"].includes(row.contentType))reject();
        const [raw]=await bucket().file(row.storagePath,{generation:row.generation}).download({validation:"crc32c"});
        const png=row.contentType==="image/png";
        if(raw.length!==row.sizeBytes||!raw.subarray(0,png?8:3).equals(Buffer.from(png?[137,80,78,71,13,10,26,10]:[255,216,255])))reject();
        const name="image-"+(i+k+1)+(png?".png":".jpg");
        names.set(assets[i+k],name);images[name]=raw.toString("base64");
      }));
    }
  }
  if((await read("getQuizDraft")).draft.version!==draftVersion)reject();
  return {title:draft.title||"Quiz",images,questions:rows.map(({content,points})=>({
    statement:content.statementLatex,options:(content.options||[]).map(o=>o.textLatex),
    points:points??content.defaultPoints??0,
    bindings:Object.fromEntries(Object.entries(content.questionAssetBindings||{}).map(([alias,id])=>[alias,names.get(id)])),
  }))};
}
