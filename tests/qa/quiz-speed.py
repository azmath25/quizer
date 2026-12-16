"""Offline Chromium audit. Run npm run build first. No credentials or external traffic.
The real router, Firebase session/cache logic and quiz runner use simulated SDK calls.
Times refer to DOM availability, not production latency or completed paint.
"""
import mimetypes
import os
from pathlib import Path
from statistics import median
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

DIST = Path(os.environ.get("QUIZER_DIST",Path(__file__).resolve().parents[2] / "dist")).resolve()
BASE = "http://127.0.0.1:4173/"
DELAY = int(os.getenv("RPC_MS", "120"))
REPEATS = int(os.getenv("SAMPLES", "3"))
BASELINE = os.getenv("BASELINE") == "1"
SDK = """
export const getApps=()=>[],initializeApp=()=>({}),getFirestore=()=>({}),getFunctions=()=>({}),
doc=()=>({}),onSnapshot=()=>()=>{},setPersistence=async()=>{},
getAuth=()=>({currentUser:location.pathname.endsWith('login.html')?null:
 {uid:"fixture",email:"demo@example.invalid",displayName:"Demo",emailVerified:true}}),
onAuthStateChanged=(a,f)=>{a.callback=f;queueMicrotask(()=>f(a.currentUser));},
signInWithEmailAndPassword=async a=>{
 a.currentUser={uid:"fixture",email:"demo@example.invalid",displayName:"Demo",emailVerified:true};
 await a.callback(a.currentUser);
},
httpsCallable=(_,name)=>async x=>window.simulate(name,x);
"""
INIT = r"""
const count=Number(new URLSearchParams(location.search).get("n"))||1;
const order=Array.from({length:count},(_,i)=>"q"+(i+1));
const now=()=>performance.now();
const user={role:"student",roleVersion:1,accountStatus:"active",capabilities:{teach:false,admin:false},profile:{displayName:"Demo"}};
const item=id=>({itemId:id,type:"open",points:1,statementLatex:"Solve $2x=4$.",options:[],answer:{value:"",revision:0}});
const allowBack=!location.search.includes("locked");
const attempt={status:"active",attemptId:"demo",quizId:"example",quizRevisionId:"rev1",quizTitle:"Demo",
  ordinal:1,order,currentFrontier:0,settings:{allowBack},uiState:{currentIndex:0,flaggedItemIds:[]},
  answeredCount:0,answeredItemIds:[],answerVersion:0};
if(location.search.includes("cached"))sessionStorage.setItem("mathquiz.session.fixture",JSON.stringify({at:Date.now(),data:user}));
window.calls=[];window.times={};
window.simulate=async(name,x)=>{
  const call={action:x.action,start:now(),ids:x.itemIds};calls.push(call);
  await new Promise(resolve=>setTimeout(resolve,window.rpcMs));
  let data;
  switch(x.action){
    case "getSessionInfo":data=user;break;
    case "getAttempt":data=attempt;break;
    case "listStars":data={items:[]};break;
    case "getAttemptQuestions":data={items:x.itemIds.map(item)};break;
    case "saveAttemptUiState":data={version:1};break;
    case "saveAnswers":data={confirmed:x.changes.map(c=>({itemId:c.itemId,revision:1})),
      answeredItemIds:["q1"],answeredCount:1,answerVersion:1,savedAt:new Date().toISOString()};break;
    case "navigateAttempt":data={uiState:{currentIndex:1,flaggedItemIds:[]},currentFrontier:1,item:item("q2")};break;
    default:throw Error("Unexpected action "+x.action);
  }
  call.end=now();
  return {data:{data,serverTime:new Date().toISOString()}};
};
new MutationObserver(()=>{
  if(document.querySelector(".auth-form"))times.login??=now();
  if(document.querySelector("#answer-text")){
    times.first??=now();
    if(document.querySelector("#question-panel mjx-container"))times.math??=now();
    if(document.querySelector(".question-meta strong")?.textContent.includes("PROBLEM 2 OF"))times.next??=now();
  }
}).observe(document,{subtree:true,childList:true});
"""

def intercept(route):
    url = route.request.url
    if url.startswith("https://www.gstatic.com/firebasejs/"):
        return route.fulfill(body=SDK, content_type="application/javascript",
                             headers={"Access-Control-Allow-Origin":"*"})
    if not url.startswith(BASE):
        return route.abort()
    path = (DIST / urlsplit(url).path.lstrip("/")).resolve()
    if not path.is_relative_to(DIST) or not path.is_file():
        return route.abort()
    route.fulfill(path=path, content_type=mimetypes.guess_type(path)[0] or "application/octet-stream")

def sample(browser, case, size):
    page = browser.new_page(viewport={"width":390,"height":844}, service_workers="block")
    page.set_default_timeout(12000)
    errors=[]
    page.on("pageerror",lambda err:errors.append(str(err)))
    held=[]
    page.route("**/*",intercept)
    if case=="slowmath":
        page.route("**/assets/mathjax.js",lambda route:held.append(route))
    page.add_init_script("window.rpcMs="+str(DELAY)+";"+INIT)
    try:
        url="login.html?returnTo=quiz.html%3Fattempt%3Ddemo" if case=="login" else f"quiz.html?attempt=demo&n={size}&mode={case}"
        page.goto(BASE+url,wait_until="commit" if case=="slowmath" else "load")
        page.wait_for_function("times.login || times.first")
        if case=="slowmath":
            assert len(held)==1 and not page.evaluate("times.math")
            intercept(held.pop())
        if case=="login":
            opened=page.evaluate("times.login")
            assert page.evaluate("performance.getEntriesByType('resource').some(r=>r.name.endsWith('/assets/mathjax.js'))")==BASELINE
            page.fill('input[type="email"]','demo@example.invalid')
            page.fill('input[type="password"]','synthetic-fixture')
            page.click('.auth-form button.primary')
            page.wait_for_selector('#question-panel mjx-container')
            assert page.evaluate("performance.getEntriesByType('resource').filter(r=>r.name.endsWith('/assets/mathjax.js')).length")==1
            assert not errors,errors
            return dict(open=opened,math=0,next=0,warm=0,mathjax=int(BASELINE),batches=[])
        page.wait_for_function("times.math")
        resources=page.evaluate("performance.getEntriesByType('resource').filter(r=>r.name.endsWith('/assets/mathjax.js')).length")
        assert resources==1,resources
        expected=1 if case=="locked" else size
        page.wait_for_function(f"calls.filter(c=>c.end && c.ids).flatMap(c=>c.ids).length>={expected}")
        if size>1:
            page.evaluate("""()=>{
              const input=document.querySelector('#answer-text');
              input.value='2';input.dispatchEvent(new Event('input',{bubbles:true}));
              times.click=performance.now();document.querySelector('#next').click();
            }""")
            page.wait_for_function("times.next && calls.some(c=>c.action==='saveAnswers'&&c.end)")
        calls,times=page.evaluate("[calls,times]")
        assert not errors,errors
        batches=[c["ids"] for c in calls if c.get("ids")]
        assert len([c for c in calls if c["action"]=="getSessionInfo"])==1
        assert all(0<len(batch)<=20 for batch in batches)
        if not BASELINE:
            assert len(batches)<=1+(expected+19)//20, batches
            reads=[c for c in calls if c.get("ids")]
            assert all(sum(c["start"]<=r["start"]<c["end"] for c in reads)<=2 for r in reads)
        assert sorted(i for b in batches for i in b)==sorted("q"+str(i+1) for i in range(expected))
        if size>1:
            assert len([c for c in calls if c["action"]=="saveAnswers"])==1
            if case=="locked":
                assert next(c["end"] for c in calls if c["action"]=="saveAnswers")<=next(c["start"] for c in calls if c["action"]=="navigateAttempt")
        return dict(open=times["first"],math=times["math"],next=times.get("next",0)-times.get("click",0),
                    mathjax=resources,
                    warm=max([c["end"] for c in calls if c.get("ids")]+[0]),
                    batches=list(map(len,batches)))
    except Exception:
        print(case,errors,page.locator("body").inner_text()[:260],page.evaluate("[calls,times]"))
        raise
    finally:
        page.close()

if __name__=="__main__":
    assert (DIST/"quiz.html").is_file(),"Run npm run build"
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_EXECUTABLE"))
        print(f"Chromium {browser.version}, {REPEATS} samples, simulated RPC {DELAY}ms")
        for case,n in [("login",0),("resume",1),("resume",30),("resume",60),("resume",100),("cached",100),("locked",100)]:
            samples=[sample(browser,case,n) for _ in range(REPEATS)]
            print(case,n,{k:round(median(s[k] for s in samples)) for k in ("open","math","next","warm","mathjax")},samples[0]["batches"],flush=True)
        if not BASELINE:
            sample(browser,"slowmath",1)
            print("PASS quiz starts while MathJax is held and renders on release")
        browser.close()
