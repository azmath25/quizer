// Restricted document generator. This is not an arbitrary TeX execution API.
// No user-controlled preamble, packages, macros, file paths, or image options.
const mathCommands=new Set(("frac dfrac tfrac sqrt binom dbinom tbinom sum prod int iint iiint oint lim limsup liminf sup inf min max log ln exp sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh gcd lcm mod bmod pmod det dim ker arg deg hom Pr " +
 "alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi omicron pi varpi rho varrho sigma varsigma tau upsilon phi varphi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega " +
 "times cdot div pm mp circ bullet ast star oplus otimes le leq leqslant ge geq geqslant neq ne approx sim simeq cong equiv propto ll gg in notin ni subset subseteq supset supseteq cup cap setminus emptyset varnothing forall exists nexists neg lnot land lor wedge vee implies iff Rightarrow Leftarrow Leftrightarrow rightarrow leftarrow leftrightarrow to mapsto uparrow downarrow " +
 "infty partial nabla ell hbar imath jmath Re Im aleph angle measuredangle triangle square Box perpendicular perp parallel mid nmid vert Vert lvert rvert lVert rVert langle rangle lceil rceil lfloor rfloor lbrace rbrace dots ldots cdots vdots ddots " +
 "left right middle big Big bigg Bigg bigl bigr Bigl Bigr biggl biggr Biggl Biggr overline underline bar vec overrightarrow overleftarrow hat widehat tilde widetilde dot ddot overbrace underbrace overset underset stackrel text textrm textbf textit mathrm mathbf mathit mathbb mathcal mathsf mathtt operatorname displaystyle textstyle scriptstyle scriptscriptstyle quad qquad enspace thinspace limits nolimits cases ").trim().split(/\s+/));
const textCommands=new Set(["textbf","textit","emph","underline","texttt"]);
const mathEnvs=new Set(["aligned","alignedat","gathered","array","matrix","pmatrix","bmatrix","Bmatrix","vmatrix","Vmatrix","smallmatrix","cases","split"]);
const tables=new Set(["array","matrix","pmatrix","bmatrix","Bmatrix","vmatrix","Vmatrix","smallmatrix","tabular"]);
const short=new Set(["\\","{","}","%","_","#","&","$"," ",",",";","!",":","|","(",")","[","]"]);
const aliases=/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const imageName=/^image-[1-9][0-9]{0,2}\.(?:png|jpg)$/;
const invalid=(reason="Unsupported LaTeX or diagram data")=>{throw Error(reason);};
function plain(s){
  return s.replace(/[\\{}%&#_$^~]/g,c=>({"\\":"\\textbackslash{}","{":"\\{","}":"\\}","%":"\\%","&":"\\&","#":"\\#","_":"\\_","$":"\\$","^":"\\textasciicircum{}","~":"\\textasciitilde{}"})[c]);
}
function fragment(value,bindings,used,math=false){
  if(typeof value!=="string"||value.length>30000)invalid();
  value=value.replace(/\r\n?/g,"\n");
  if(/[\u0000-\u0008\u000b-\u001f\u007f]|\^\^/.test(value))invalid();
  let out="",i=0,depth=0;const environments=[];
  while(i<value.length){
    const rest=value.slice(i);
    if(!math){
      const delim=rest.startsWith("$$")?["$$","$$","\\[","\\]"]:rest.startsWith("\\[")?["\\[","\\[","\\[","\\]"]:rest.startsWith("\\(")?["\\(","\\)","\\(","\\)"]:rest.startsWith("$")?["$","$","\\(","\\)"]:null;
      if(delim){
        const closing=delim[0]==="\\["?"\\]":delim[1];
        let end=i+delim[0].length;
        while((end=value.indexOf(closing,end))>=0&&closing.startsWith("$")&&value[end-1]==="\\")end+=closing.length;
        if(end<0)invalid("Unclosed math delimiter");
        out+=delim[2]+fragment(value.slice(i+delim[0].length,end),{},used,true)+delim[3];
        i=end+closing.length;continue;
      }
      // Text tables accept only simple columns. Math cells still go
      // through the normal delimiter parser and command allowlist.
      const table=rest.match(/^\\begin\s*\{tabular\}\s*\{([lcr| ]{1,80})\}/);
      if(table){
        if(environments.includes("tabular")||!/[lcr]/.test(table[1]))invalid("Invalid table columns");
        environments.push("tabular");
        out+="\\begin{tabular}{"+table[1]+"}";i+=table[0].length;continue;
      }
      const tableEnd=rest.match(/^\\end\s*\{tabular\}/);
      if(tableEnd){
        if(environments.pop()!=="tabular")invalid("Unbalanced tabular environment");
        out+="\\end{tabular}";i+=tableEnd[0].length;continue;
      }
      if(rest[0]==="&"&&environments.at(-1)==="tabular"){out+="&";i++;continue;}
      const wrapper=rest.match(/^\\(begin|end)\{(center|figure|enumerate|itemize)\}(?:\[[^\]\r\n]{0,150}\])?/);
      if(wrapper){
        const [,cmd,env]=wrapper;
        if(cmd==="begin")environments.push(env);
        else if(environments.pop()!==env)invalid("Unbalanced "+env+" environment");
        if(env==="enumerate"||env==="itemize")out+="\\"+cmd+"{"+env+"}";
        else out+="\\par ";
        i+=wrapper[0].length;continue;
      }
      if(/^\\item(?![A-Za-z])/.test(rest)){
        if(!environments.some(env=>env==="enumerate"||env==="itemize"))invalid("List item outside list");
        out+="\\item ";i+=5;continue;
      }
      const figure=rest.match(/^\\includegraphics(?:\[[^\]\r\n]{0,150}\])?\s*\{([^}]{1,128})\}/);
      if(figure){
        const alias=figure[1].trim(),name=bindings[alias];
        if(!aliases.test(alias)||!Object.hasOwn(bindings,alias)||!imageName.test(name))invalid("Unbound diagram reference");
        used.add(name);
        out+="\\par\\noindent\\includegraphics[width=0.65\\linewidth,height=0.28\\textheight,keepaspectratio]{"+name+"}\\par ";
        i+=figure[0].length;continue;
      }
    }
    const c=value[i];
    if(c==="\\"){
      const word=rest.match(/^\\([A-Za-z]+)/);
      if(word){
        const cmd=word[1];
        if(math&&(cmd==="begin"||cmd==="end")){
          const env=rest.match(/^\\(?:begin|end)\s*\{([A-Za-z]+)\}/);
          if(!env||!mathEnvs.has(env[1]))invalid();
          if(cmd==="begin")environments.push(env[1]);
          else if(environments.pop()!==env[1])invalid();
          out+="\\"+cmd+"{"+env[1]+"}";i+=env[0].length;continue;
        }
        if(tables.has(environments.at(-1))){
          if(cmd==="hline"){out+="\\hline";i+=word[0].length;continue;}
          if(cmd==="cline"){
            const range=rest.match(/^\\cline\s*\{\s*([1-9]\d?)\s*-\s*([1-9]\d?)\s*\}/);
            if(!range||Number(range[1])>Number(range[2]))invalid("Invalid table column range");
            out+="\\cline{"+range[1]+"-"+range[2]+"}";i+=range[0].length;continue;
          }
        }
        if((math&&!mathCommands.has(cmd))||(!math&&!textCommands.has(cmd)))invalid("Unsupported LaTeX command: \\"+cmd);
        // MathJax accepts these spellings but AMS LaTeX needs the equivalents.
        out+=cmd==="perpendicular"?"\\perp{}":cmd==="omicron"?"{o}":cmd==="lcm"?"\\operatorname{lcm}":word[0];
        i+=word[0].length;continue;
      }
      const next=value[i+1];
      if(!next||!short.has(next)||["(",")","[","]"].includes(next))invalid();
      out+=c+next;i+=2;continue;
    }
    if(c==="{"){depth++;if(depth>40)invalid();out+=c;}
    else if(c==="}"){if(--depth<0)invalid();out+=c;}
    else if(math){
      if(c==="$"||c==="#")invalid();
      out+=c==="%"?"\\%":c;
    }else out+=plain(c);
    i++;
  }
  if(depth||environments.length)invalid("Unbalanced braces or LaTeX environment");
  return out;
}
export function makeQuizPdfSource(data){
  if(!data||typeof data!=="object"||Array.isArray(data)||Object.keys(data).some(k=>!["title","questions","images"].includes(k)))invalid();
  const {title,questions,images={}}=data;
  if(typeof title!=="string"||title.length>200||!Array.isArray(questions)||!questions.length||questions.length>100||!images||typeof images!=="object"||Array.isArray(images)||Object.keys(images).length>100)invalid();
  let size=0;
  for(const [name,encoded] of Object.entries(images)){
    if(!imageName.test(name)||typeof encoded!=="string"||encoded.length>5333336||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))invalid();
    size+=encoded.length;if(size>12500000)invalid();
  }
  const used=new Set();
  const parts=["\\documentclass[11pt,a4paper]{article}","\\usepackage[margin=16mm]{geometry}","\\usepackage{amsmath,amssymb,graphicx,fontspec}",
    // Latin Modern lacks capital schwa. Use an installed Unicode font and
    // fail visibly on lost glyphs instead of delivering an incomplete quiz.
    "\\IfFontExistsTF{DejaVu Serif}{\\setmainfont{DejaVu Serif}}{\\IfFontExistsTF{Noto Serif}{\\setmainfont{Noto Serif}}{\\IfFontExistsTF{FreeSerif}{\\setmainfont{FreeSerif}}{}}}",
    "\\tracinglostchars=3","\\setlength{\\parindent}{0pt}","\\begin{document}","\\begin{center}\\Large\\textbf{"+plain(title)+"}\\end{center}"];
  const lineMap=[];
  let nextLine=parts.join("\n").split(/\r\n?|\n/).length+1;
  function append(fragment,question,field){
    const count=fragment.split(/\r\n?|\n/).length;
    lineMap.push({first:nextLine,last:nextLine+count-1,question,field});
    nextLine+=count;
    parts.push(fragment);
  }
  for(const [i,q] of questions.entries()){
    if(!q||typeof q!=="object"||Object.keys(q).some(k=>!["statement","options","points","bindings"].includes(k))||!Array.isArray(q.options)||q.options.length>12||!q.bindings||typeof q.bindings!=="object"||Array.isArray(q.bindings)||Object.keys(q.bindings).length>20)invalid();
    for(const [alias,name] of Object.entries(q.bindings))if(!aliases.test(alias)||!imageName.test(name)||!Object.hasOwn(images,name))invalid();
    const points=Number.isFinite(q.points)&&q.points>=0&&q.points<=1000?" ("+q.points+" pts)":"";
    const render=(value,field)=>{
      try{return fragment(value,q.bindings,used);}
      catch(error){throw Error("Question "+(i+1)+" · "+field+": "+error.message);}
    };
    append("\\par\\medskip\\noindent\\textbf{"+(i+1)+".}"+points+" "+render(q.statement,"statement"),i+1,"statement");
    for(const [j,opt] of q.options.entries())append("\\par\\noindent\\hspace*{4mm}\\textbf{"+String.fromCharCode(65+j)+".} "+render(opt,"option "+String.fromCharCode(65+j)),i+1,"option "+String.fromCharCode(65+j));
  }
  parts.push("\\end{document}");
  const source=parts.join("\n");
  if(Buffer.byteLength(source)>240000)invalid("Quiz LaTeX exceeds the document size limit");
  return {source,lineMap,images:Object.fromEntries(Object.entries(images).filter(([name])=>used.has(name)))};
}
