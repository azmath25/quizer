import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const read=path=>readFileSync(new URL("../../"+path,import.meta.url),"utf8");
const pages=[
  ["catalog","frontend/src/catalog.tsx","Quiz collections"],
  ["teaching","frontend/src/teaching.tsx","Teaching workspace"],
  ["activity","frontend/src/activity.tsx","Activity"],
  ["problems","frontend/src/problems.tsx","Problem bank"],
  ["manage","frontend/src/quiz-manage.tsx","Quiz management"],
  ["create/edit","frontend/src/quiz-editor.tsx","Creation method"],
  ["admin","frontend/src/admin.tsx","Administration"],
];

test("Every public workspace submenu uses the shared anchored class",()=>{
  const shared=read("frontend/src/shared.tsx");
  assert.match(shared,/className=\{select \? 'qx-tabs workspace-subnav' : 'tabs workspace-subnav'\}/);
  assert.match(shared,/role="tablist"\s+aria-label=\{label\}/);
  for(const [name,file,label] of pages){
    const content=read(file);
    if(name==="create/edit"){
      assert.match(content,/className="tabs workspace-subnav" role="tablist" aria-label="Creation method"/);
    } else {
      assert.match(content,new RegExp('<Tabs\\b[^>]*label="'+label+'"|<Tabs[\\s\\S]*?label="'+label+'"'),name);
    }
  }
  assert.match(read("frontend/src/quiz-editor.tsx"),
    /className="tabs workspace-subnav mobile-editor-tabs" role="tablist" aria-label="Quiz editor"/);
});

test("Primary menus precede variable-height headings and administration instructions",()=>{
  for(const [name,file,label] of pages){
    const src=read(file);
    const head=src.search(/className="(?:page-heading|qx-heading)"|<Heading\b/);
    const tabs=src.search(/className="tabs workspace-subnav"|<Tabs\b/);
    assert(tabs>=0&&head>tabs,name+" must precede its heading");
    const gap=src.slice(tabs,head);
    assert(!gap.includes('className="admin-intro"'),
      "Administration intro must not shift the tab bar down");
  }
  const admin=read("frontend/src/admin.tsx");
  assert(admin.indexOf("admin-intro")>
    admin.indexOf('<Tabs'));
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
