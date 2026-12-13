// Client hints only suppress delivery of immutable public content. They never
// grant access to an attempt, an item, answers, grades or solutions.
export function cachedItems(attempt, revision, ids, permitted){
  if(revision!==attempt.quizRevisionId || !Array.isArray(ids) || ids.length>100 ||
     ids.some(id=>typeof id!=="string"))return new Set();
  const allowed=new Set(permitted);
  return new Set(ids.filter(id=>allowed.has(id)));
}
