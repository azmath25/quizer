import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const root = new URL("../../", import.meta.url);
const read = path => readFileSync(new URL(path, root), "utf8");
const escape = value => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;")
  .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const icon = () => "<svg></svg>";
const linkButton = (label,url,tone) =>
  `<a class="button ${tone}" href="${escape(url)}">${escape(label)}</a>`;
const badge = label => `<span>${escape(label)}</span>`;
const empty = (title,text,action) => `<div class="empty">${escape(title)} ${escape(text)} ${action}</div>`;
const notice = text => `<div class="notice">${escape(text)}</div>`;
const quizCard = q => `<article class="quiz-card">${escape(q.title)}</article>`;

function homeRunner(data) {
  const source = read("js/pages/home.js")
    .replace(/^import .*\n/gm,"")
    .replace(/^export /gm,"");
  const calls = [];
  const apiSWR = async (key,payload,draw) => {
    calls.push({key,payload});
    draw(data);
  };
  const mount = new Function("apiSWR","linkButton","quizCard","empty","e",
    "icon","badge","date","notice",source+"\nreturn mount;")(
      apiSWR,linkButton,quizCard,empty,escape,icon,badge,
      () => "Nov 8",notice);
  const root = {innerHTML:""};
  return {run: async session => {await mount(root,session);return {html:root.innerHTML,calls};}};
}
const guest = {user:null,capabilities:{teach:false,admin:false},profile:null};
const student = {user:{uid:"student",emailVerified:true},
  capabilities:{teach:false,admin:false},profile:{displayName:"Student"}};
const teacher = {user:{uid:"teacher",emailVerified:true},
  capabilities:{teach:true,admin:false},profile:{displayName:"Teacher"}};

test("F1 home guest has exactly one next action and no decorative/empty second column",async()=>{
  const {html,calls} = await homeRunner({
    publicQuizzes:[{id:"quiz1",title:"Algebra"}],attempts:[],
  }).run(guest);
  assert.equal(calls.length,1);
  assert.equal(calls[0].key,"getHomeSummary");
  assert.equal((html.match(/Browse quizzes/g)||[]).length,1);
  assert.match(html,/Mathematics quizzes/);
  assert.match(html,/home-content-single/);
  assert.doesNotMatch(html,/class="home-rail"/);
  assert.doesNotMatch(html,/Quick access|home-action-list|home-metrics|<nav/);
  assert.match(html,/Algebra/);
});

test("F1 teacher continues active attempt first without competing Create Quiz button",async()=>{
  const {html,calls} = await homeRunner({
    myQuizzes:[{id:"quiz1",title:"Geometry"}],
    attempts:[{id:"attempt1",status:"active",quizTitle:"Geometry",startedAt:"2026-11-08"}],
    marking:[],
  }).run(teacher);
  assert.equal(calls.length,1);
  assert.match(html,/Continue where you left off/);
  assert.match(html,/href="quiz\.html\?attempt=attempt1"/);
  assert.ok(html.indexOf("<h2>Continue</h2>")<html.indexOf("Your quizzes"));
  assert.doesNotMatch(html,/Create quiz/);
  assert.doesNotMatch(html,/class="home-rail"/);
});

test("F1 teacher shows actual pending reviews in one sidebar and no extra API calls",async()=>{
  const {html,calls} = await homeRunner({
    myQuizzes:[{id:"quiz1",title:"Geometry"}],
    attempts:[],marking:[{
      id:"attempt2",quizTitle:"Geometry",studentDisplayName:"Student",
      pending:2,
    }],
  }).run(teacher);
  assert.equal(calls.length,1);
  assert.match(html,/Create quiz/);
  assert.match(html,/home-rail/);
  assert.match(html,/Needs marking/);
  assert.match(html,/results\.html\?id=attempt2/);
  assert.doesNotMatch(html,/Recent results/);
});

test("F1 signed-in student sees their own recent results without extra controls",async()=>{
  const {html,calls} = await homeRunner({
    publicQuizzes:[{title:"Numbers",id:"quiz2"}],
    attempts:[{id:"past",status:"completed",quizTitle:"Numbers",startedAt:"2026-11-08"}],
  }).run(student);
  assert.equal(calls.length,1);
  assert.match(html,/Recent results/);
  assert.match(html,/results\.html\?id=past/);
  assert.doesNotMatch(html,/Create quiz|Quick access|Save your progress/);
});

test("F1 global header has one Home link and a shared responsive menu with role checks",()=>{
  const shell = read("js/components/shell.js");
  const css = read("assets/css/atlas-v2.css");
  const html = read("index.html");
  const font = read("assets/css/tokens.css");
  const desktopLinks = shell.slice(shell.indexOf("const links ="),shell.indexOf("const THEMES"));
  assert.doesNotMatch(desktopLinks,/\["home", "index\.html", "Home"\]/);
  assert.match(shell,/navLink\(\["home","index.html","Home"\]\)/);
  assert.match(shell,/aria-controls="q-nav-extra"/);
  assert.match(shell,/key !== "ai" \|\| s\.capabilities\.teach \|\| s\.capabilities\.admin/);
  assert.match(shell,/key !== "admin" \|\| s\.capabilities\.admin/);
  assert.match(css,/\.q-mobile-toggle\{display:inline-grid\}/);
  assert.match(css,/\.q-nav-extra\[hidden\]\{display:none\}/);
  assert.match(css,/home-content\.home-content-single/);
  assert.doesNotMatch(html,/fonts\.googleapis\.com|fonts\.gstatic\.com/);
  assert.match(font,/--brand: #0281af/);
});

test("F1 document library requirement is planned, not prematurely exposed as extraction",()=>{
  const spec=read("docs/QUIZER_FRONTEND_DESIGN_SYSTEM_F0_20261108.md");
  assert.match(spec,/Default Documents screen is the document library, not an extraction form/);
  assert.match(spec,/Unfiled/);
  assert.match(spec,/New extraction/);
  // F1 must not wire extraction changes or create new data models.
  const home=read("js/pages/home.js");
  const shell=read("js/components/shell.js");
  assert.doesNotMatch(home+shell,/submitMimoBatch|submitMimoExtraction|createImportJob/);
});

function shellNav(session,{compact=false,page="home"}={}) {
  const code=read("js/components/shell.js")
    .replace(/^import .*\n/gm,"")
    .replace(/^export /gm,"")+"\nreturn mountShell;";
  const elements={};
  const make=()=>({dataset:{},innerHTML:"",style:{setProperty(){}},
    addEventListener(){},setAttribute(k,v){this[k]=v},getAttribute(k){return this[k]},
    replaceChildren(){},prepend(){},querySelector:k=>elements[k]||null,
    removeAttribute(k){delete this[k]},classList:{remove(){},add(){},toggle(){}}});
  for(const selector of ["#site-header","#desktop-nav","#account-link","#mobile-nav",
    ".header-inner",".q-nav-extra",".q-nav-toggle","span","#site-footer","#theme-trigger","#theme-menu",".brand"]){
    elements[selector]=make();
  }
  elements[".q-nav-extra"].hidden=true;
  const links=[];
  elements["#site-header"].querySelectorAll=()=>{
    const html=elements["#desktop-nav"].innerHTML+elements[".q-nav-extra"].innerHTML;
    for(const href of urls(html))links.push({...make(),href});
    return [...links,elements["#account-link"]];
  };
  let mobileToggle;
  const dom={
    createElement:()=>mobileToggle=make(),
    body:{dataset:{page},hasAttribute(k){return Object.hasOwn(this,k)},toggleAttribute(k,on){if(on)this[k]=true;else delete this[k]}},dispatchEvent(){},
    documentElement:{dataset:{},style:{setProperty(){}}},
    querySelector:selector=>elements[selector]||null,
    querySelectorAll:()=>[],
    addEventListener(){},
  };
  const storage={getItem:()=>null,setItem(){}};
  const window={matchMedia:()=>({matches:compact,addEventListener(){}})};
  const mount=new Function("location","watchSession","getSession","icon","e","document",
    "window","localStorage",code)(
      {hash:""},callback=>callback({...session,roleResolved:true}),()=>session,icon,escape,dom,window,storage);
  mount({showAssistant:false,showBackdrop:false});
  const toggle=compact?mobileToggle:elements[".q-nav-toggle"];
  toggle.onclick();
  assert.equal(toggle["aria-expanded"],"true");
  assert.equal(elements[".q-nav-extra"].hidden,false);
  toggle.onclick();
  assert.equal(elements[".q-nav-extra"].hidden,true);
  return {routes:links.map(a=>a.href),active:links.filter(a=>a["aria-current"]==="page").map(a=>a.href),
    account:elements["#account-link"],mobile:elements["#mobile-nav"]};
}
const urls=markup=>[...markup.matchAll(/href="([^"]+)"/g)].map(x=>x[1]);

test("F1 actual header renders guest navigation once, without private teacher/admin links",()=>{
  const n=shellNav({...guest,authResolved:true});
  assert.deepEqual(n.routes,["index.html","quizzes.html"]);
  assert.equal(n.account.href,"login.html");
  assert.deepEqual(n.active,["index.html"]);
});
test("F1 actual tablet header keeps student Activity accessible",()=>{
  const n=shellNav({...student,authResolved:true},{compact:true});
  assert.deepEqual(n.routes,["index.html","quizzes.html","activity.html"]);
  assert.equal(n.account.href,"profile.html");
});

test("F1 teacher/admin nav keeps each route only once with no duplicated bottom nav",()=>{
  for(const admin of [false,true])for(const compact of [false,true]){
    const session={...teacher,authResolved:true,capabilities:{teach:true,admin}};
    const n=shellNav(session,{compact});
    assert.deepEqual(n.routes,["index.html","quizzes.html","activity.html","activity.html#jobs","teaching.html","ai.html",...(admin?["admin.html"]:[])]);
    assert.equal(n.account.href,"profile.html");
    assert.equal(n.mobile.hidden,true);
  }
});

test("F1 nested quiz and teaching routes highlight exactly one navigation section",()=>{
  const session={...teacher,authResolved:true,capabilities:{teach:true,admin:true}};
  const cases={
    catalog:"quizzes.html",quiz:"quizzes.html",access:"quizzes.html",
    "quiz-editor":"teaching.html","quiz-manage":"teaching.html",
    problems:"teaching.html","problem-edit":"teaching.html",
    results:"activity.html",ai:"ai.html",admin:"admin.html",
  };
  for(const [page,href] of Object.entries(cases)){
    for(const compact of [false,true]){
      const nav=shellNav(session,{page,compact});
      assert.deepEqual(nav.active,[href],page+" / compact="+compact);
    }
  }
});
