import {validateProblem,validateMetadata} from "../../shared/schema.js";

/** Pure final conversion. Never import unapproved or incomplete AI review. */
export function buildApprovedImportRecords(prepared,{
  title="Reviewed mathematics extraction",target="quiz",visibility="private",
}={}){
  if(!prepared||!Array.isArray(prepared.items)||!prepared.items.length||
      prepared.items.length>500||!["quiz","bank"].includes(target))
    throw new Error("Invalid reviewed import");
  const provisional=prepared.schema==="quizer.private_extraction_draft.v1";
  if(provisional&&(target!=="quiz"||visibility!=="private"||prepared.items.length>100))throw Error("AI drafts must stay private until edited and published.");
  const seen=new Set();
  return prepared.items.map((item,i)=>{
    const itemId=provisional?item.draft_id:item.review_id;
    if(typeof itemId!=="string"||!/^page\d+_item\d+$/.test(itemId)||seen.has(itemId)||
      (!provisional&&(!item.reviewed_by||!item.reviewed_at)))
      throw new Error("Missing unique question identifier");
    seen.add(itemId);
    // Reviewed exports carry the immutable grading schema version. The
    // problem-creation contract accepts ONLY grading fields; it independently
    // attaches gradingVersion=1 during normalization. Never send that
    // metadata back as an untrusted grading field.
    if(!item.grading||typeof item.grading!=="object"||
       Array.isArray(item.grading))
      throw new Error("Invalid reviewed grading");
    const {gradingVersion,...grading}=item.grading;
    if(gradingVersion!==undefined&&gradingVersion!==1)
      throw new Error("Unsupported reviewed grading version");
    const normalized=validateProblem(item.content,grading);
    const metadata=validateMetadata({
      title:`${title} — ${i+1}`.slice(0,200),
      subject:"Mathematics",difficulty:"",tags:[],
      bankVisibility:target==="bank"?visibility:"private",
    });
    return {
      importItemKey:"problem_"+i,originalQuestionId:itemId,
      content:normalized.content,
      grading:((({gradingVersion,...fields})=>fields)(normalized.grading)),
      metadata,points:normalized.content.defaultPoints,
    };
  });
}
