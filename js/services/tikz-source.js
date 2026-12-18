// Only complete pictures. Never append missing drawing commands or guess geometry.
export function tikzSource(text){
  const raw=String(text||"").trim();
  const fenced=raw.match(/^\x60{3}(?:latex|tex|tikz)?\s*\n([\s\S]*?)\n\x60{3}$/i);
  const source=(fenced?.[1]??raw).trim();
  if(source.includes("\x60\x60\x60"))return null;
  const code=source.replace(/\\[^\r\n]|%[^\r\n]*/g,s=>s.startsWith("%")?"":s).trim();
  if(!/\\begin\s*\{tikzpicture\}/.test(code)||!/\\end\s*\{tikzpicture\}/.test(code))return null;
  const endPicture=/\\end\s*\{tikzpicture\}$/.test(code);
  if(/^\\documentclass\b/.test(code)&&/\\begin\s*\{document\}/.test(code)){
    if(/\\end\s*\{document\}$/.test(code))return source;
    if(endPicture&&!/\\end\s*\{document\}/.test(code))return source+"\n\\end{document}";
  }
  if(/^\\begin\s*\{tikzpicture\}/.test(code)&&endPicture){
    return ["\\documentclass[border=4pt]{standalone}","\\usepackage{amsmath,amssymb,tikz}",
      "\\usetikzlibrary{3d,calc,arrows.meta,positioning,angles,quotes}",
      "\\begin{document}",source,"\\end{document}"].join("\n");
  }
  return null;
}
