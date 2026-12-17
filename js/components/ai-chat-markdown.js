import {parseLatex} from "../../shared/latex-parser.js";
import {latexDiagnostics} from "../../shared/latex-quality.js";
import {recoverQuizArtifact} from "../../shared/quiz-artifact.js";
/**
 * Deliberately small Markdown + MathJax renderer for untrusted AI replies.
 * It never parses model text as HTML. Math is added as plain-text TeX nodes
 * for the site's restricted, local MathJax configuration to typeset.
 */
const INLINE = /(\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$\$[\s\S]*?\$\$|\$[^$\n]+\$|\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|_[^_\n]+_|\x60[^\x60\n]+\x60|\[[^\]\n]+\]\([^)]+\))/g;
const UNSAFE_TEX = /\\(?:href|url|style|require|class|cssId|htmlClass|htmlStyle|htmlId|htmlData|includegraphics|input)\b/gi;

function inline(parent, input, depth = 0) {
  if (depth > 3) { parent.append(document.createTextNode(input)); return; }
  const regex = new RegExp(INLINE.source, "g");
  let last = 0;
  for (const match of input.matchAll(regex)) {
    const token = match[0];
    if (match.index > last) parent.append(document.createTextNode(input.slice(last, match.index).replace(/\\\|/g,"|")));
    let node;
    if (token.startsWith("$") || token.startsWith("\\(") || token.startsWith("\\[")) {
      node = document.createElement("span");
      node.className = "qa-math";
      node.textContent = token.replace(UNSAFE_TEX, "\\text");
      node.qaOriginalTex = token;
    } else if (token.charCodeAt(0) === 96) {
      node = document.createElement("code");
      node.textContent = token.slice(1, -1);
    } else if (token.startsWith("**") || token.startsWith("__")) {
      node = document.createElement("strong");
      inline(node, token.slice(2, -2), depth + 1);
    } else if (token.startsWith("*") || token.startsWith("_")) {
      node = document.createElement("em");
      inline(node, token.slice(1, -1), depth + 1);
    } else {
      const parts = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      const url = parts?.[2]?.trim() || "";
      if (/^https?:\/\/[^/\s]+/i.test(url)) {
        node = document.createElement("a");
        node.href = url;
        node.target = "_blank";
        node.rel = "noopener noreferrer";
        node.textContent = parts[1];
      } else {
        node = document.createTextNode(parts?.[1] || token);
      }
    }
    parent.append(node);
    last = match.index + token.length;
  }
  if (last < input.length) parent.append(document.createTextNode(input.slice(last).replace(/\\\|/g,"|")));
}


function tableCells(line) {
  const text=line.trim();
  const protectedRanges=[...text.matchAll(/\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$\$[\s\S]*?\$\$|\$[^$\n]+\$|\x60[^\x60\n]+\x60/g)]
    .map(m=>[m.index,m.index+m[0].length]);
  let cells=[], start=0, range=0;
  for(let i=0;i<text.length;i++){
    while(range<protectedRanges.length&&protectedRanges[range][1]<=i)range++;
    if(protectedRanges[range]&&i>=protectedRanges[range][0])continue;
    if(text[i]==="\\"){i++;continue;}
    if(text[i]==="|"){cells.push(text.slice(start,i).trim());start=i+1;}
  }
  if(!cells.length)return null;
  cells.push(text.slice(start).trim());
  if(text.startsWith("|"))cells.shift();
  if(text.endsWith("|")&&cells.at(-1)==="")cells.pop();
  return cells;
}
function tableStart(lines,i){
  const head=tableCells(lines[i]||""), sep=tableCells(lines[i+1]||"");
  return head&&sep&&head.length>=2&&head.length===sep.length&&sep.every(x=>/^:?-{3,}:?$/.test(x))?{head,sep}:null;
}
function makeTable(lines,i,info){
  const wrap=document.createElement("div");wrap.className="qa-table-scroll";
  const table=document.createElement("table");table.className="qa-table";
  const head=document.createElement("thead"), body=document.createElement("tbody");
  const row=(parent,values,tag)=>{
    const tr=document.createElement("tr");
    values.forEach((value,j)=>{
      const cell=document.createElement(tag);
      if(info.sep[j].endsWith(":"))cell.className=info.sep[j].startsWith(":")?"qa-align-center":"qa-align-right";
      inline(cell,value);tr.append(cell);
    });parent.append(tr);
  };
  row(head,info.head,"th");i+=2;
  while(i<lines.length&&lines[i].trim()){
    const cells=tableCells(lines[i]);
    if(!cells||cells.length!==info.head.length||tableStart(lines,i))break;
    row(body,cells,"td");i++;
  }
  table.append(head,body);wrap.append(table);return {wrap,next:i};
}

const isSpecial = (line) => /^(\s*$|#{1,3} |[-*] |[0-9]+\. |> |\x60{3}|\\\[|\$\$)/.test(line);

// The quiz format is a document DSL, not a MathJax math environment.
// Use the same parser as quiz import, but never save or execute a preview.
const QUIZ_START=/^\\(?:quiztitle\s*\{|begin\s*\{(?:problem|exercise|question|questions)\})/;
function quizPreview(source){
  const raw=source.trim();
  if(!QUIZ_START.test(raw))return null;
  const card=document.createElement("section");card.className="qa-quiz-preview";
  const element=(tag,cls,text)=>{
    const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=text;return node;
  };
  const recovered=recoverQuizArtifact(raw);
  const previewSource=recovered?.partial?recovered.source:raw;
  const sourceDetails=element("details","qa-quiz-source");
  const code=element("pre","",previewSource);
  sourceDetails.append(element("summary","","Quiz LaTeX source"),code);
  try{
    if(latexDiagnostics(previewSource).length)throw Error("Unbalanced LaTeX delimiters or environments.");
    const {quiz,warnings}=parseLatex(previewSource,{filename:"Quiz"});
    if(quiz.questions.length>100)throw Error("Quiz preview supports at most 100 questions.");
    const title=element("h3","qa-quiz-title");inline(title,quiz.title);
    card.append(title,element("p","qa-quiz-meta",quiz.questions.length+" questions"));
    if(recovered?.partial)card.append(element("p","qa-quiz-warning",`Partial quiz — ${recovered.count} valid questions recovered. The unfinished or invalid ending was excluded. Review before using.`));
    const render=(target,value)=>{
      renderChatMarkdown(target,value,{quizPreviewEnabled:false});
      target.classList.remove("qa-rich-message");
    };
    for(const [i,q] of quiz.questions.entries()){
      const item=element("article","qa-quiz-question");
      item.append(element("h4","qa-quiz-number","Question "+(i+1)));
      const statement=element("div","qa-quiz-statement");render(statement,q.prompt);item.append(statement);
      if(q.type==="choice"){
        const options=element("ol","qa-quiz-choices");options.type="A";
        for(const o of q.options){
          const li=element("li","");render(li,o.text);options.append(li);
        }
        item.append(options);
      }
      const answer=q.type==="choice"?String.fromCharCode(65+q.options.findIndex(o=>o.id===q.answer))+" · "+q.options.find(o=>o.id===q.answer)?.text:(q.answers||[]).join(" | ");
      if(answer||q.explanation){
        const details=element("details","qa-quiz-solution");
        details.append(element("summary","","Answer & solution"));
        if(answer){
          const response=element("div","qa-quiz-answer");
          response.append(element("strong","","Answer: "));
          // Open answers may be raw TeX without explicit math delimiters.
          inline(response,q.type==="open"&&/\\[a-zA-Z]+|[_^]/.test(answer)&&!/(?:\$|\\\(|\\\[)/.test(answer)?"\\("+answer+"\\)":answer);
          details.append(response);
        }
        if(q.explanation){const solution=element("div","qa-quiz-explanation");render(solution,q.explanation);details.append(solution);}
        item.append(details);
      }
      card.append(item);
    }
    if(warnings.length){const warning=element("p","qa-quiz-warning",warnings.join(" "));card.append(warning);}
  }catch(error){
    card.replaceChildren(element("p","qa-quiz-warning","Quiz preview unavailable: "+error.message));
    sourceDetails.open=true;
  }
  card.append(sourceDetails);
  if(recovered?.partial){
    const original=element("details","qa-quiz-original");
    original.append(element("summary","","Original response (including excluded ending)"),element("pre","",raw));
    card.append(original);
  }
  return card;
}
const STANDALONE_ENV=/^\s*\\begin\{(equation\*?|align\*?|alignat\*?|gather\*?|aligned|alignedat|gathered|array|matrix|pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|smallmatrix|cases)\}/;
function standaloneMath(raw,env){
  let normalized=raw.trim();
  if(/^equation/.test(env))normalized=normalized.slice(normalized.indexOf("}")+1,normalized.lastIndexOf("\\end{"));
  else {
    const mapped=({align:"aligned","align*":"aligned",alignat:"alignedat","alignat*":"alignedat",gather:"gathered","gather*":"gathered"})[env];
    if(mapped)normalized=normalized.replace("\\begin{"+env+"}","\\begin{"+mapped+"}").replace("\\end{"+env+"}","\\end{"+mapped+"}");
  }
  const math=document.createElement("div");math.className="qa-display-math qa-math";
  math.textContent=("\\["+normalized+"\\]").replace(UNSAFE_TEX,"\\text");math.qaOriginalTex=raw;return math;
}

export function renderChatMarkdown(target, source, {quizPreviewEnabled=true,linkedDiagram=false}={}) {
  // Model text is untrusted; bound DOM work and keep it entirely text-based.
  const raw=String(source || "").slice(0,16000).replace(/\r\n?/g,"\n");
  // Saved quiz reads show their authorized diagrams separately. Keep the
  // original TeX for copying and leave ordinary chat/code samples intact.
  const display=linkedDiagram ? raw.replace(/\\includegraphics(?:\[[^\]\n]*\])?\s*\{[^{}\n]+\}/g,"") : raw;
  const lines=display.split("\n");
  target.classList.add("qa-rich-message");
  if(quizPreviewEnabled){
    const quiz=quizPreview(raw);
    if(quiz){target.replaceChildren(quiz);return;}
  }
  const output = document.createDocumentFragment();
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const table=tableStart(lines,i);
    if(table){const parsed=makeTable(lines,i,table);output.append(parsed.wrap);i=parsed.next;continue;}
    if(/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)){output.append(document.createElement("hr"));i++;continue;}
    if (line.startsWith("\x60\x60\x60")) {
      const pre = document.createElement("pre");
      const code = document.createElement("code");
      i++;
      const contents = [];
      while (i < lines.length && !lines[i].startsWith("\x60\x60\x60")) contents.push(lines[i++]);
      if (i < lines.length) i++;
      const quiz=quizPreviewEnabled?quizPreview(contents.join("\n")):null;
      if(quiz){output.append(quiz);continue;}
      code.textContent = contents.join("\n");
      pre.append(code); output.append(pre); continue;
    }
    const env=STANDALONE_ENV.exec(line);
    if(env){
      const chunks=[line],end="\\end{"+env[1]+"}";i++;
      while(!chunks.at(-1).includes(end)&&i<lines.length&&lines[i].trim())chunks.push(lines[i++]);
      const joined=chunks.join("\n");
      if(joined.includes(end)&&!latexDiagnostics(joined).length)output.append(standaloneMath(joined,env[1]));
      else {const pre=document.createElement("pre");pre.className="qa-tex-uncompiled";pre.textContent="Uncompiled LaTeX:\n"+joined;output.append(pre);}
      continue;
    }
    if (line.trimStart().startsWith("$$") || line.trimStart().startsWith("\\[")) {
      const opener = line.trimStart().startsWith("$$") ? "$$" : "\\[";
      const closer = opener === "$$" ? "$$" : "\\]";
      const chunks = [line.trimStart()];
      i++;
      let joined = chunks.join("\n");
      while (!joined.slice(opener.length).includes(closer) &&
          i < lines.length && lines[i].trim()) {
        chunks.push(lines[i++]);
        joined = chunks.join("\n");
      }
      if (!joined.slice(opener.length).includes(closer)) {
        const unfinished = document.createElement("pre");
        unfinished.className = "qa-tex-uncompiled";
        unfinished.textContent = "Uncompiled LaTeX (missing " + closer + "):\n" + joined;
        output.append(unfinished);
        continue;
      }
      const math = document.createElement("div");
      math.className = "qa-display-math qa-math";
      math.textContent = joined.replace(UNSAFE_TEX, "\\text");
      math.qaOriginalTex = joined;
      output.append(math); continue;
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) {
      const node = document.createElement("h" + Math.min(heading[1].length + 2, 5));
      inline(node, heading[2]); output.append(node); i++; continue;
    }
    const unordered = /^[-*]\s+/.test(line);
    const ordered = /^\d+\.\s+/.test(line);
    if (unordered || ordered) {
      const list = document.createElement(ordered ? "ol" : "ul");
      const itemPattern = ordered ? /^\d+\.\s+(.*)$/ : /^[-*]\s+(.*)$/;
      while (i < lines.length) {
        const match = itemPattern.exec(lines[i]);
        if (!match) break;
        const item = document.createElement("li");
        inline(item, match[1]); list.append(item); i++;
      }
      output.append(list); continue;
    }
    if (line.startsWith("> ")) {
      const quote = document.createElement("blockquote");
      const text = [];
      while (i < lines.length && lines[i].startsWith("> ")) text.push(lines[i++].slice(2));
      inline(quote, text.join("\n")); output.append(quote); continue;
    }
    const paragraph = document.createElement("p");
    const text = [lines[i++]];
    while (i < lines.length && !isSpecial(lines[i]) && !STANDALONE_ENV.test(lines[i]) && !tableStart(lines,i) && !/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(lines[i])) text.push(lines[i++]);
    inline(paragraph, text.join("\n")); output.append(paragraph);
  }
  target.replaceChildren(output);
}

/**
 * MathJax can render an unknown control sequence as an error marker.
 * Keep the original, unmodified model TeX available after typesetting,
 * and EXPAND it automatically when MathJax produced an error or failed.
 * No raw model HTML is added to the DOM.
 */
export async function typesetChatMarkdown(root, typeset) {
  const nodes=[...root.querySelectorAll(".qa-math")].filter(n=>typeof n.qaOriginalTex==="string"&&!n.qaSourceAdded);
  let failed=false;
  try { await typeset(root,{strict:true}); } catch { failed=true; }
  const groups=new Map();
  for(const node of nodes){
    if(!node.isConnected||node.qaSourceAdded)continue;
    let owner=node;
    while(owner!==root&&!String(owner.className||"").split(" ").includes("qa-rich-message"))owner=owner.parentElement||owner.parent||root;
    if(!groups.has(owner))groups.set(owner,[]);
    // The local SVG renderer marks unknown commands as red mtext. An
    // unbalanced group can also leave only the original text, with no SVG.
    const invalid=failed||!node.querySelector("mjx-container")||
      !!node.querySelector('mjx-merror,.mjx-merror,.MathJax_Error,[data-mjx-error],[data-mml-node="merror"],[data-mml-node="mtext"][fill="red"][stroke="red"]');
    groups.get(owner).push({raw:node.qaOriginalTex,invalid});
    node.qaSourceAdded=true;
  }
  for(const [owner,items] of groups){
    const invalid=items.some(x=>x.invalid);
    if(!invalid&&owner.querySelector(".qa-quiz-source"))continue;
    const details=document.createElement("details");details.className="qa-tex-source qa-message-source";details.open=invalid;
    const label=document.createElement("summary");label.textContent=invalid?"LaTeX rendering issue — source":"LaTeX source";
    const source=document.createElement("pre"),code=document.createElement("code");
    code.textContent=items.map(x=>x.raw).join("\n\n");
    source.append(code);details.append(label,source);owner.append(details);
  }
}
