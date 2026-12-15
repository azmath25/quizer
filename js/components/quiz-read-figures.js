import {resolveImages} from "../services/assets.js";
import {getSession} from "../firebase-client.js";

// Persist IDs only. Always obtain a fresh, owner-authorized URL for this session.
export function readFigures(value){
  const valid=id=>typeof id==="string"&&/^[-\w]{1,128}$/.test(id);
  if(!valid(value?.quizId)||!["draft","published"].includes(value.source)||
     !Array.isArray(value.assetIds)||value.assetIds.length>20||!value.assetIds.every(valid))return null;
  return {quizId:value.quizId,source:value.source,assetIds:[...new Set(value.assetIds)]};
}

export function appendQuizFigures(body,value){
  const figures=readFigures(value);
  if(!figures)return;
  const {quizId,source,assetIds}=figures,epoch=getSession().epoch;
  const images=assetIds.map((id,i)=>{
    const img=document.createElement("img");
    img.alt="Question diagram "+(i+1);
    img.loading="lazy";img.style.maxWidth="100%";
    body.append(img);return img;
  });
  const display=(img,url)=>{
    if(epoch!==getSession().epoch||!img.isConnected)return;
    if(url)img.src=url;
    else img.alt="Diagram unavailable. Open the quiz to check access.";
  };
  if(source==="draft"){
    const bindings=Object.fromEntries(assetIds.map((id,i)=>[i,id]));
    void resolveImages(bindings,{kind:"quiz_draft",id:quizId})
      .then(urls=>images.forEach((img,i)=>display(img,urls[i])),()=>images.forEach(img=>display(img)));
  }else{
    assetIds.forEach((id,i)=>{
      void resolveImages({figure:id},{kind:"owned_upload",id})
        .then(urls=>display(images[i],urls.figure),()=>display(images[i]));
    });
  }
}
