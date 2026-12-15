// Use the owner's actual snapshot as the cursor, including the ID tie-break
// for jobs submitted at the same instant. Never trust client timestamps.
export async function historyPage(db,collection,uid,before,limit,fail){
  let query=db.collection(collection).where("uid","==",uid).orderBy("createdAt","desc");
  if(before!=null){
    if(typeof before!=="string"||!/^[a-f0-9]{64}$/.test(before))fail("INVALID_FIELDS");
    const anchor=await db.doc(collection+"/"+before).get();
    if(!anchor.exists||anchor.data()?.uid!==uid)fail("JOB_NOT_FOUND");
    query=query.startAfter(anchor);
  }
  const result=await query.limit(limit+1).get();
  const docs=result.docs.slice(0,limit);
  return {docs,...(result.docs.length>limit?{before:docs.at(-1).id}:{})};
}
