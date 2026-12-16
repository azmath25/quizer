import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const read=path=>readFileSync(new URL("../../"+path,import.meta.url),"utf8");
const pages=[
  ["teaching","js/pages/teaching.js","Teaching workspace"],
  ["activity","js/pages/activity.js","Activity"],
  ["problems","js/pages/problems.js","Problem bank"],
  ["manage","js/pages/quiz-manage.js","Quiz management"],
  ["create/edit","frontend/src/quiz-editor.tsx","Creation method"],
  ["admin","js/pages/admin.js","Administration"],
];

test("Every public workspace submenu uses the shared anchored class",()=>{
  for(const [name,file,label] of pages){
    const content=read(file);
    assert.match(content,new RegExp(
      'class(?:Name)?="tabs workspace-subnav" role="tablist" aria-label="'+label+'"'),
      name+" must use the page-level subnav component");
  }
  assert.match(read("frontend/src/quiz-editor.tsx"),
    /className="tabs workspace-subnav mobile-editor-tabs" role="tablist" aria-label="Quiz editor"/);
});

test("Primary menus precede variable-height headings and administration instructions",()=>{
  for(const [name,file,label] of pages){
    const src=read(file);
    const head=src.indexOf(file.endsWith(".tsx")?'className="page-heading"':"pageHead(");
    const tabs=src.search(/class(?:Name)?="tabs workspace-subnav"/);
    assert(tabs>=0&&head>tabs,name+" must precede its heading");
    const gap=src.slice(tabs,head);
    assert(!gap.includes('class="admin-intro"'),
      "Administration intro must not shift the tab bar down");
  }
  const admin=read("js/pages/admin.js");
  assert(admin.indexOf("admin-intro")>
    admin.indexOf('class="tabs workspace-subnav"'));
  const editor=read("frontend/src/quiz-editor.tsx");
  const editIndex=editor.indexOf('aria-label="Quiz editor"');
  assert(editIndex>0);
  assert(/<div data-message=""><\/div>\s*<form id=/.test(editor.slice(editIndex)),"Editor keeps its error/status destination after tabs");
});

test("Only primary menus share normal-flow geometry, nested preview tabs remain independent",()=>{
  const css=read("assets/css/layout.css");
  assert.match(css,/main > div > \.tabs\.workspace-subnav\s*\{/);
  assert.match(css,/position: static;/);
  assert.match(css,/min-height: 52px/);
  assert.match(css,/min-height: 44px;\s*flex-shrink: 0;/);
  const editor=read("frontend/src/quiz-editor.tsx");
  assert.match(editor,/className="tabs mobile-editor-tabs" role="tablist" aria-label="Import preview"/);
  assert.doesNotMatch(editor,/className="tabs workspace-subnav mobile-editor-tabs" role="tablist" aria-label="Import preview"/);
  assert.match(css,/grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
});
