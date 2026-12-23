import {createHash} from "node:crypto";
import {createExtractionTransport} from "./extraction.js";
import {workflowPolicy} from "./workflow-policy.js";
import {MIMO_CHAT_CONFIG} from "./teacher-chat.js";

// Opt-in only. No fallback from a failed visual run to another paid extraction.
export function directImagePolicy(){
  const policy=workflowPolicy("image.direct",MIMO_CHAT_CONFIG);
  return policy.workflowId==="qnext_image_direct"&&[1,2].includes(policy.version)?policy:null;
}

export function directImageBinding(deps){
  const policy=directImagePolicy();
  if(!policy)deps.fail("MIMO_NOT_CONFIGURED");
  return {...policy,id:"image.direct",execution:"background",instruction:"",...imageUpload(deps)};
}

export function imageUpload({uid,assetId,asset,storage,projectKey,fetchImpl,fail}){
  if(!storage)fail("MIMO_NOT_CONFIGURED");
  const type=asset.contentType,ext=type==="image/png"?"png":type==="image/jpeg"?"jpg":null;
  if(!ext||asset.ownerId!==uid||asset.status!=="ready"||asset.kind!=="image"||
      asset.storagePath!==`assets/${uid}/${assetId}/image.${ext}`||!asset.generation||
      !Number.isSafeInteger(asset.sizeBytes)||asset.sizeBytes<8||asset.sizeBytes>8*1024*1024)
    fail("INVALID_IMAGE_ASSET");
  return {imageIdentity:assetId+":"+asset.sha256,
    uploadImage:async()=>{
      const [bytes]=await storage().file(asset.storagePath,{generation:asset.generation}).download();
      if(bytes.length!==asset.sizeBytes||createHash("sha256").update(bytes).digest("hex")!==asset.sha256||
        !(ext==="png"?bytes.subarray(0,8).equals(Buffer.from("89504e470d0a1a0a","hex")):
            bytes.subarray(0,3).equals(Buffer.from("ffd8ff","hex"))))fail("INVALID_IMAGE_ASSET");
      const uploaded=await createExtractionTransport(projectKey,fetchImpl).upload({
        bytes,contentType:type,fileName:"diagram."+ext,digest:asset.sha256});
      return uploaded.id;
    }};
}
