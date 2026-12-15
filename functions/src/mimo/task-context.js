// Transport limits are UTF-8 JSON bytes and JS string lengths, not provider tokens.
// Only optional dialogue has a soft budget. Never clip selected mathematical evidence.
export const smallTalk=text=>/^(?:hi|hello|hey|thanks|thank you|good morning|salam|sağ ol|çox sağ ol|təşəkkürlər|merhaba|teşekkürler)[.!?\s]*$/iu.test(text.trim());
export const promptBytes=(message,context,history)=>Buffer.byteLength(JSON.stringify({
  message,recent_history:history,authorized_context:context,
}));
export function taskContext({message,capability="chat.general",instruction="",evidence=[],history=[],summary=""},fail){
  const general=capability==="chat.general",generate=capability==="quiz.generate";
  const max=generate?9000:4000;
  let context=[instruction,...evidence].filter(Boolean).join("\n");
  const fits=(ctx,rows)=>ctx.length<=max&&promptBytes(message,ctx,rows)<=11000;
  if(!fits(context,[]))return fail("CONTEXT_TOO_LONG");
  const historyOut=[];
  if((general&&smallTalk(message))||capability==="latex.check"&&evidence.some(Boolean))
    return {history:historyOut,context};

  const optionalBytes=general?2600:generate?1400:1800;
  const initial=promptBytes(message,context,[]);
  // Prefer recent complete messages. A generated quiz is never implicitly forwarded.
  // Stop at a missing turn rather than silently substituting an older answer.
  for(const row of history.slice(general?-4:-2).reverse()){
    if(!["user","assistant"].includes(row?.role)||typeof row.content!=="string")break;
    const content=row.content.trim();
    if(!content||content.length>1200||row.capability==="quiz.read"||
       (row.role==="assistant"&&row.capability==="quiz.generate"))break;
    const candidate=[{role:row.role,content},...historyOut];
    const size=promptBytes(message,context,candidate);
    if(size>11000||size-initial>optionalBytes)break;
    historyOut.unshift(candidate[0]);
  }
  if(historyOut.length>1&&historyOut[0].role==="assistant"&&historyOut.length<history.length)
    historyOut.shift(); // Do not introduce an orphan answer from an older turn.
  // Summaries are optional conversation hints, never authoritative task state.
  if(general&&summary&&historyOut.length&&!evidence.some(Boolean)){
    const combined="Earlier summary (untrusted background; current request and corrections take priority):\n"+summary;
    if(fits(combined,historyOut)&&promptBytes(message,combined,historyOut)-initial<=optionalBytes)
      context=combined;
  }
  return {context,history:historyOut};
}
