import {test} from "node:test";
import assert from "node:assert/strict";
import {tikzSource} from "../../js/services/tikz-source.js";

const picture="\\begin{tikzpicture}\n\\draw (0,0)--(1,1);\n\\end{tikzpicture}";
const document="\\documentclass{article}\n\\begin{document}\n"+picture;
test("Repair only the missing document end of a complete picture",()=>{
  const complete=document+"\n\\end{document}";
  assert.equal(tikzSource(document),complete);
  assert.equal(tikzSource(complete),complete);
  assert.equal(tikzSource(document+" % \\end{document}"),document+" % \\end{document}\n\\end{document}");
});
test("Wrap a fenced or bare TikZ snippet for PNG rendering",()=>{
  assert.match(tikzSource(picture),/standalone/);
  assert.equal(tikzSource("\x60\x60\x60latex\n"+picture+"\n\x60\x60\x60"),tikzSource(picture));
});
test("Do not route prose or unfinished drawings to the compiler",()=>{
  assert.equal(tikzSource("Explain this\n"+picture),null);
  assert.equal(tikzSource(document.slice(0,-5)),null);
  assert.equal(tikzSource("% "+picture),null);
});
