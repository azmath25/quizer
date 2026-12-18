// Only whole, explicit requests qualify. An ambiguous number (e.g. Q29) is
// never interpreted as the size of a new quiz.
export function requestedCount(message){
  const text=String(message||"").trim();
  const hits=[...text.matchAll(/(?:^|[\s,(])([1-9]\d?|100)(?:[- ](?:questions?|problems?|items?)\b|\s+suallıq(?=\s|$)|\s+sual(?=\s|$|[.!?]))/giu)];
  if(hits.length!==1||/\b(?:at least|at most|about|around|up to|between|more|additional|or|to|fewer than|less than)\s+\d|\d\s*(?:[-–/+]|\bor\b|\bto\b)\s*\d|(?:ən az|ən çox|təxminən)\s+\d/i.test(text))return null;
  return Number(hits[0][1]);
}

export function localEdit(message){
  const s=message.trim();
  const points=s.match(/^set (?:question\s*|q\s*#?)(100|[1-9]\d?) to ([1-9]\d{0,2}|1000) points?[.!]?$/i)
    ||s.match(/^(100|[1-9]\d?)(?:-?(?:cı|ci|cu|cü))? sualı ([1-9]\d{0,2}|1000) bal et[.!]?$/iu);
  if(points)return {number:+points[1],points:+points[2]};
  const difficulty=s.match(/^make (?:question\s*|q\s*#?)(100|[1-9]\d?) (?:harder|easier)(?:,? without changing (?:the )?topic)?[.!]?$/i)
    ||s.match(/^(100|[1-9]\d?)(?:-?(?:cı|ci|cu|cü))? sualı (?:mövzunu dəyişmədən )?(?:çətinləşdir|asanlaşdır|daha çətin et|dəyiş)[.!]?$/iu);
  return difficulty?{number:+difficulty[1]}:null;
}

// Explicit read-only commands never consume an AI run.
export function localQuizRead(message){
  return parseRead(message,true);
}
function parseRead(message,allowSource){
  let input=String(message||"").normalize("NFKC").replace(/İ/g,"I").trim();
  const match=input.match(/^(?:show|read|find|give me|tell me)\s+(?:the\s+)?(published|draft)\s+|\s+(?:in|from)\s+(?:the\s+)?(published|draft)(?:\s+version)?\s*[?.!]?$/i);
  if(match&&allowSource){
    input=match[1]?input.replace(/^(show|read|find|give me|tell me)\s+(?:the\s+)?(?:published|draft)\s+/i,"$1 "):input.slice(0,match.index);
    const target=parseRead(input,false);
    return target?{...target,source:(match[1]||match[2]).toLowerCase()}:null;
  }
  const qualified=input.match(/^(.*?\d\s+(?:from|in|of)\s+(?:the\s+)?)(published|draft)\s+(.+\s+quiz\s*[?.!]?)$/i);
  if(qualified&&allowSource){
    const target=parseRead(qualified[1]+qualified[3],false);
    return target?{...target,source:qualified[2].toLowerCase()}:null;
  }
  const az=input.match(/^(?:(.+?)\s+(?:quiz|test|sınaq)(?:ində|ında|indən|ından|də|da)?\s+)?(100|[1-9]\d?)(?:-?(?:cı|ci|cu|cü))?\s*(?:sualı|sual|suali|məsələni)\s+(?:göstər|goster|oxu)\s*[?.!]?$/iu);
  if(az&&(az[1]||"").length<=160)return {action:"read",title:az[1]?.trim()||"",number:Number(az[2])};
  const named=input.match(/^find\s+(?:the\s+)?(.+?)\s+quiz\s+(?:and\s+)?(?:tell me(?:\s+what is)?|show me|show|give me|read)\s+(?:the\s+)?(?:problem|question|q)\s*#?\s*(100|[1-9]\d?)\s*[?.!]?$/i)
    ||input.match(/^(?:show|read|give me|tell me)\s+(?:the\s+)?(?:problem|question|q)\s*#?\s*(100|[1-9]\d?)\s+(?:in|from|of)\s+(?:the\s+)?(.+?)\s+quiz\s*[?.!]?$/i);
  if(named){const reverse=/^(?:show|read|give me|tell me)\b/i.test(input);const title=(reverse?named[2]:named[1]).trim();if(title.length<=160)return {action:"read",title,number:Number(reverse?named[1]:named[2])};}
  const linked=input.match(/^(?:show|read|give me|tell me(?: what is)?)\s+(?:the\s+)?(?:problem|question|q)\s*#?\s*(100|[1-9]\d?)\s*[?.!]?$/i);
  if(linked)return {action:"read",title:"",number:Number(linked[1])};
  return shortRead(input);
}
function shortRead(input){
    const text=input.replace(/[?.!]+$/u,"").trim();
    const m=text.match(/^(.*?)(?:^|[\s,:·–-])(?:problem|question|q|sual|məsələ)\s*[:#№]?\s*(100|[1-9]\d?)\s*(?:göstər|goster|tap|oxu)?$/iu)
      ||text.match(/^(.*?)(?:^|[\s,:·–-])(100|[1-9]\d?)(?:-?(?:cı|ci|cu|cü))?\s*(?:sual(?:ı|i|ını|ini)?|məsələ(?:ni)?)(?:\s+(?:göstər|goster|tap|oxu))?$/iu)
      ||text.match(/^(.+?\s+(?:quiz|test|sınaq))\s*[:#№-]?\s*(100|[1-9]\d?)$/iu);
    if(!m)return null;
    let title=m[1].trim().replace(/^(?:show(?: me)?|read|find|get)\s+(?:the\s+)?/iu,"").replace(/[\s,:·–-]+$/u,"");
    const source=title.match(/^(draft|published)\s+/i);
    if(source)title=title.slice(source[0].length);
    const explicit=/(?:^|\s)(?:quiz|test|sına[qğ])(?:i|ı|ini|ını|in|ın|inin|ının|ində|ında|indən|ından|də|da)?$/iu;
    const named=explicit.test(title);
    title=title.replace(/^(?:quiz|test)\s*:\s*/iu,"").replace(explicit,"").trim().replace(/^["“](.+)["”]$/u,"$1");
    if(title.length>160||/[\n;!?]/u.test(title)||
       /(?:^|\s)(?:solve|create|write|generate|make|give|explain|answer|change|edit|rename|remove|delete|add|replace|check|review|rewrite|move|set|compare|and|then|həll|izah|yaz|sil|dəyiş|hazırla|və|sonra)(?:\s|$)/iu.test(title))return null;
    if(!named&&title&&/^\d+$/.test(title))return null;
    return {action:"read",title,number:+m[2],...(source?{source:source[1].toLowerCase()}:{})};
}
