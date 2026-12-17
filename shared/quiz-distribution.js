// Keep the creation grammar narrow. Arbitrary references to Q29 must not
// schedule a generation task. Group counts are validated again on the server.
const totalPattern=/(?:^|\s)(100|[1-9]\d?)(?:(?:-|\s+)(?:(?:multiple[- ]choice|open[- ]ended|mcq|easy|medium|hard|advanced|basic)\s+){0,2}(?:questions?|problems?|items?)\b|\s+suallıq(?=\s|$)|\s+sual(?=[\s,:;.!?]|$))/iu;
const difficulty=/\b(easy|medium|hard|advanced|basic|asan|orta)\b|(?:^|\s)(çətin|yüksək)(?=\s|$)/iu;
const type=/multiple[- ]choice|\bmcq\b|test tipli|qapalı|open[- ]ended|açıq/iu;
const normalizeDifficulty=s=>({easy:"easy",basic:"easy",asan:"easy",orta:"medium",medium:"medium",hard:"hard",advanced:"hard","çətin":"hard","yüksək":"hard"})[s?.trim().toLowerCase()];
const normalizeType=s=>!s?null:/open|açıq/iu.test(s)?"open":"choice";

export function batchCount(message){
  const s=String(message||"").trim();
  if(!/^(?:(?:please\s+)?(?:create|generate|write|make|prepare)\b|(?:100|[1-9]\d?)\s+(?:suallıq|sual|questions?|problems?)(?=\s|[,:;.!?]|$))/iu.test(s)&&
     !/(?:hazırla|yarat|düzəlt|tərtib et)[.!]?$/iu.test(s))return null;
  if(/\babout\s+\d|\b(?:roughly|between|around|up to|at least|at most|additional|previous|attached|instead|existing)\b|(?:təxminən|ən az|ən çox|əvvəlki)|\d\s*(?:[-–/+]|or|to)\s*\d+\s*(?:questions?|problems?|sual)/iu.test(s))return null;
  const total=Number(s.match(totalPattern)?.[1]);
  return total>6?total:null;
}

// Language instructions are still sent verbatim in request. Exclude
// standalone output directions from the topic quotas without guessing a locale.
function topicText(text){
  return text
    .replace(/(?:^|[,;.\n]|\s+(?:and|və)\s+)\s*(?:write\s+|give\s+)?(?:questions?|statements?|choices?|options?|solutions?|answers?|explanations?|title)\s+(?:(?:should|must)\s+be\s+)?in\s+[\p{L}\p{M}-]+(?:\s+only)?(?=\s*(?:$|[,;.!?\n]|and\s))/giu," ")
    .replace(/(?:^|[,;.\n]|\s+və\s+)\s*(?:suallar[ı]?|həllər[i]?|cavablar[ı]?|izahlar[ı]?|variantlar[ı]?|başlıq)\s+[\p{L}\p{M}-]+(?:ca|cə|\s+dilində)(?:\s+(?:olsun|yaz))?(?=\s*(?:$|[,;.!?\n]|və\s))/giu," ");
}

export function distributeQuiz(message){
  const total=batchCount(message);
  if(!total)return null;
  const pieces=topicText(message.trim()).trim().split(/\s*[:\n]\s*/u);
  const header=pieces.shift();
  const main=header.replace(totalPattern," ").replace(/^(?:please\s+)?(?:create|generate|write|make|prepare)\b/iu,"")
    .replace(/\b(?:me|a|an|quiz|test|on|about|in|covering|for|questions?|problems?)\b|suallıq|hazırla|yarat|düzəlt|tərtib et/giu," ")
    .replace(/[.!?]+$/u,"").replace(/\s+/gu," ").trim();
  const parts=(pieces.length?pieces.join(";"):main).split(/\s*(?:[,;]|\s+(?:and|və)\s+)\s*/iu).filter(Boolean);
  if(!parts.length)parts.push("General mathematics");
  const defaultType=normalizeType(header.match(type)?.[0])||"open";
  const defaultDifficulty=normalizeDifficulty(header.match(difficulty)?.[0])||"mixed";
  const groups=parts.map(raw=>{
    const count=raw.match(/^(\d{1,3})(?:\s+|$)/u);
    const label=raw.replace(/^\d{1,3}\s+/u,"").replace(/\b(?:questions?|problems?)\b|suallar?|sual/giu," ").trim();
    const tier=label.match(difficulty)?.[0],kind=label.match(type)?.[0];
    const topic=label.replace(difficulty," ").replace(type," ").replace(/\s+/gu," ").replace(/[.!?]+$/u,"").trim()||
      main.replace(difficulty," ").replace(type," ").trim()||"General mathematics";
    if(topic.length>120||/[\u0000-\u001f]/.test(topic))throw Error("INVALID_DISTRIBUTION");
    return {topic,difficulty:normalizeDifficulty(tier)||(parts.length===1||pieces.length?defaultDifficulty:"mixed"),
      type:normalizeType(kind)||(parts.length===1||pieces.length?defaultType:"open"),...(count?{count:Number(count[1])}:{})};
  });
  return {total,groups};
}
