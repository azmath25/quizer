// Structural checks only. Successful validation says nothing about mathematical truth.
export function latexDiagnostics(text){
  const stack=[],issues=[];
  const close=(expected,index)=>{
    if(stack.at(-1)?.end===expected)stack.pop();
    else issues.push({index,unexpected:expected});
  };
  for(const match of text.matchAll(/\\(?:begin|end)\s*\{[\w*]+\}|\\[\s\S]|\$\$|[$\{\}]/gu)){
    const token=match[0],index=match.index;
    if(token.startsWith("\\begin"))stack.push({end:token.replace(/begin\s*/,"end"),index});
    else if(token.startsWith("\\end"))close(token.replace(/end\s*/,"end"),index);
    else if(token==="{"||token==="\\("||token==="\\[")
      stack.push({index,end:({"{":"}","\\(":"\\)","\\[":"\\]"})[token]});
    else if(["}","\\)","\\]"].includes(token))close(token,index);
    else if(token==="$"||token==="$$"){
      if(stack.at(-1)?.end===token)stack.pop();
      else stack.push({index,end:token});
    }
  }
  return [...issues,...stack].slice(0,10);
}
