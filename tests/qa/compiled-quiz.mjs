// Independent of Firebase and Mimo. Requires XeLaTeX and Poppler.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {makeQuizPdfSource} from "../../functions/src/mimo/quiz-pdf-source.js";

const cwd=mkdtempSync(join(tmpdir(),"quiz-pdf-"));
const run=(bin,...args)=>execFileSync(bin,args,{cwd,timeout:30000,encoding:"utf8"});
try{
  const title="Ədədlər nəzəriyyəsi • Azərbaycan";
  const questions=Array.from({length:35},()=>({
    statement:"Əgər $x^2=9$ olarsa, $x$ hansı qiymətləri ala bilər?",
    bindings:{},options:["$-3$","$3$","Hər ikisi"],points:2
  }));
  questions[0].statement+=" \\includegraphics{diagram}";
  questions[1].statement+=String.raw` $f(x)=\lvert x\rvert\leqslant\lVert x\rVert$`;
  questions[2].statement+=String.raw` $\overrightarrow{AB}\perpendicular CD,\ \lcm(2,3)\geqslant\omicron$`;
  questions[10].statement+=String.raw` \[
    \begin{array}{|c|c|}\hline x & f(x) \\ \hline
    1 & 11 \\ \cline{1-2} 2 & 22 \\ \hline\end{array}\]`;
  questions[11].statement+=String.raw` \begin{tabular}{|l|r|}\hline
    Input & Output \\ \hline $3$ & $33$ \\ \hline\end{tabular}`;
  questions[0].bindings.diagram="image-1.png";
  const images={"image-1.png":"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="};
  const doc=makeQuizPdfSource({title,questions,images});
  writeFileSync(join(cwd,"quiz.tex"),doc.source);
  for(const [name,base64] of Object.entries(doc.images))writeFileSync(join(cwd,name),Buffer.from(base64,"base64"));
  run("xelatex","-no-shell-escape","-halt-on-error","-interaction=nonstopmode","quiz.tex");
  const text=run("pdftotext","-layout","quiz.pdf","-");
  assert.ok(text.includes(title));
  assert.match(text,/1\s+11\s+2\s+22/);
  assert.match(text,/Input\s+Output[\s\S]{0,145}\b3\s+33\b/);
  assert.ok(text.split("\f").filter(page=>page.trim()).length>1);
  assert.ok(!text.includes("�"));
  assert.doesNotMatch(readFileSync(join(cwd,"quiz.log"),"utf8"),/Missing character:/);
  assert.deepEqual([...text.matchAll(/^\s*(\d+)\. \(2 pts\) Əgər/gm)].map(m=>+m[1]),questions.map((_,i)=>i+1));
  assert.match(run("pdfimages","-list","quiz.pdf"),/^\s*1\s+\d+\s+image\s+/m);
  console.log("PASS compiled 35 questions, Azerbaijani glyphs, separate numbering and embedded PNG");
}finally{
  rmSync(cwd,{recursive:true,force:true});
}
