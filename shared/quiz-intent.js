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
