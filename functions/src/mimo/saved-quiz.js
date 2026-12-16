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
  const result=await assembleRows(draft.title,rows,db,bucket);
  if((await read("getQuizDraft")).draft.version!==draftVersion)reject();
  return result;
}

// Only the authorized, immutable attempt determines questions, order and assets.
// Never forward any user-supplied content, scores, answers or solutions.
export async function assembleAttempt(data,{auth,dispatch,db,bucket}){
  const reject=()=>{throw Error("Attempt export unavailable");};
  const attemptId=data?.attemptId;
  if(!auth?.uid||auth.token?.email_verified!==true||Object.keys(data).length!==1||
    typeof attemptId!=="string"||!/^[-\w]{1,128}$/.test(attemptId))reject();
  const stored=(await db.doc("attempts/"+attemptId).get()).data();
  if(stored?.studentId!==auth.uid||!["submitted","timed_out"].includes(stored.status)||
    !stored.quizRevisionId||!Array.isArray(stored.order)||!stored.order.length||stored.order.length>100)reject();
  const rows=[];
  for(let offset=0;offset<stored.order.length;offset+=20){
    const {attempt,items}=(await dispatch(auth,{apiVersion:2,action:"getAttemptResult",
      attemptId,offset,limit:20})).data;
    if(attempt?.attemptId!==attemptId||attempt.canGrade||attempt.status!==stored.status||
      attempt.quizRevisionId!==stored.quizRevisionId||!Array.isArray(items)||
      items.length!==Math.min(20,stored.order.length-offset))reject();
    for(const item of items){
      if(item.itemId!==stored.order[rows.length])reject();
      const options=item.options||[], ids=stored.optionOrder?.[item.itemId];
      if(ids&&(!Array.isArray(ids)||ids.length!==options.length||new Set(ids).size!==ids.length))reject();
      const ordered=ids?ids.map(id=>options.find(o=>o.id===id)):options;
      if(ordered.some(o=>!o))reject();
      rows.push({points:item.points,content:{statementLatex:item.statementLatex,
        options:ordered,questionAssetBindings:item.questionAssetBindings}});
    }
  }
  return assembleRows(stored.quizTitle,rows,db,bucket);
}

async function assembleRows(title,rows,db,bucket){
  const reject=()=>{throw Error("Quiz diagram unavailable");};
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
  return {title:title||"Quiz",images,questions:rows.map(({content,points})=>({
    statement:content.statementLatex,options:(content.options||[]).map(o=>o.textLatex),
    points:points??content.defaultPoints??0,
    bindings:Object.fromEntries(Object.entries(content.questionAssetBindings||{}).map(([alias,id])=>[alias,names.get(id)])),
  }))};
}
