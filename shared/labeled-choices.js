// Recover a consecutive list at the end of a prompt. Never infer a key.
export function splitLabeledChoices(text,{minimum=4}={}){
  if(typeof text!=="string"||text.length>30000)return null;
  const matches=[...text.matchAll(/(?:^|\s)(?:\(([A-L])\)|([A-L])([).:]))(?=\s|[0-9$\\+−-]|(?<=\))\p{L})/gu)];
  if(matches.length<minimum||matches.length>12)return null;
  const statement=text.slice(0,matches[0].index).trim();
  if(!statement)return null;
  const choices=[];
  for(const [i,m] of matches.entries()){
    if((m[1]||m[2])!==String.fromCharCode(65+i)||m[3]!==matches[0][3])return null;
    const value=text.slice(m.index+m[0].length,matches[i+1]?.index).trim();
    if(!value||value.length>10000||/\n\s*\n|(?:^|\n)\s*(?:answer|solution|cavab|həll)\s*:/i.test(value))return null;
    choices.push(value);
  }
  return {statement,choices};
}
