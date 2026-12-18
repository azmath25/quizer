"""Browser tests against the release build. All data and identities are fixtures."""
import os, mimetypes
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

dist=Path(os.environ.get("QUIZER_DIST",Path(__file__).resolve().parents[2]/"dist")).resolve()
base="http://127.0.0.1:4173/quizer/"
stub="""
const role=window.role, teacher=role==='teacher'||role==='admin';
const s={epoch:1,authResolved:true,roleResolved:true,accountStatus:"active",
  user:role==='guest'?null:{uid:'tester',emailVerified:true,email:'test@example.invalid'},
  role,capabilities:{teach:teacher,admin:role==='admin',ai:teacher,resultAi:true},
  profile:{displayName:"Taylor Demo",preferences:{theme:"light",textScale:1}}};
const quiz=(id,title,subject,questionCount,durationSeconds,totalPoints)=>({
  id,quizId:id,title,subject,questionCount,durationSeconds,totalPoints,ownerDisplayName:"Demo Teacher",
  maxAttempts:null,canStart:true,publishedRevisionId:"one"});
const rows=[quiz("a","Quadratic equations","Algebra",20,1800,100),quiz("b","Triangles and circles","Geometry",15,1500,75),
  quiz("c","Limits and continuity","Calculus",10,600,50),quiz("d","Counting and probability","Combinatorics",25,1800,100)];
const attempt={id:"t",attemptId:"t",quizTitle:"Quadratic equations",startedAt:"2026-12-01T12:00:00Z",status:"submitted",ordinal:1,studentDisplayName:"Demo Student",pending:2};
export const getSession=()=>s,watchSession=fn=>{fn(s);window.tick=()=>fn(s);return ()=>{}},initFirebase=async()=>{},errorMessage=e=>e.message;
export const logout=async()=>{},loginWithGoogle=async()=>{},loginWithEmail=async()=>{},createAccount=async()=>{},resetPassword=async()=>{},refreshSession=async()=>{},reloadAccount=async()=>{},resendVerification=async()=>{};
export const getFirebaseServices=async()=>({functionsSDK:{httpsCallable:()=>async x=>{
 window.reads.push(x);
 let data={items:[]};
 if(x.action==="getHomeSummary")data={myQuizzes:rows,publicQuizzes:rows,attempts:s.user?[attempt]:[],marking:teacher?[attempt]:[]};
 if(x.action==="getQuizOverview")data=rows[0];
 if(["listPublicQuizzes","listAvailableQuizzes","listMyQuizzes"].includes(x.action))data={items:x.lifecycle==="trashed"?[]:rows.filter(q=>!x.search||q.title.startsWith(x.search))};
 if(["listMyAttempts","listTeacherAttempts"].includes(x.action))data={items:[attempt]};
 return {data:{data,serverTime:new Date().toISOString()}};
}}});
"""

def intercept(route):
    url=route.request.url
    if not url.startswith(base):
        return route.abort()
    file=(dist/urlsplit(url).path.removeprefix("/quizer/")).resolve()
    if not file.is_relative_to(dist) or not file.is_file():
        return route.abort()
    if file.name=="firebase-client.js":
        return route.fulfill(body=stub,content_type="application/javascript")
    route.fulfill(path=file,content_type=mimetypes.guess_type(str(file))[0] or "application/octet-stream")

def capture(page,name):
    page.evaluate("document.fonts.ready")
    size=page.evaluate("({w:document.documentElement.scrollWidth,v:innerWidth})")
    assert size['w']<=size['v']+1,(name,size)
    if folder:=os.getenv("SCREEN_DIR"):
        page.screenshot(path=str(Path(folder)/(name+".png")),full_page=True,animations="disabled")

def check(browser,role,width):
    page=browser.new_page(viewport={"width":width,"height":850},service_workers="block")
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.on("console",lambda m:print(m.text[:190]) if m.type=="error" else None)
    page.set_default_timeout(20000)
    page.route("**/*",intercept)
    page.add_init_script(f"window.role='{role}';window.reads=[];localStorage.setItem('mathquiz.tour.v1.tester','1')")
    name=f"{role}-{width}"
    if role in ("teacher","admin"):
        page.add_init_script(r"""sessionStorage.setItem('mathquiz.assistant.mimo.v1.tester',
            JSON.stringify({messages:[{role:"assistant",text:"Solve "+String.raw`\(x^2+1=5\)`+".",confirmed:true}]}))""")
    try:
        page.goto(base+"index.html")
        page.locator(".qx-tile").first.wait_for()
        if role in ("teacher","admin"):
            page.locator("#ai-assistant").wait_for(state="attached")
        capture(page,name)
        if role in ("teacher","admin"):
            page.click(".qx-assist button:first-child" if width<=800 else ".ai-dock .ai-fab[aria-expanded]")
            page.locator(".ai-panel .ai-log mjx-container").first.wait_for()
            capture(page,name+"-popup")
            page.click("[data-ai=close]")
            assert not page.locator(".ai-panel").is_visible()
        assert page.evaluate("reads.filter(r=>r.action==='getHomeSummary').length")==1
        if width<=800:
            page.click("#qx-menu")
            page.evaluate("tick()")
            page.click("h1")
            assert page.locator("#desktop-nav").is_visible()
            logo=page.locator(".qx-logo").bounding_box()
            items=page.locator("#desktop-nav a").evaluate_all("nodes=>nodes.map(n=>n.getBoundingClientRect().toJSON())")
            assert items[0]["top"]>=logo["y"]+logo["height"]
            assert all(a["left"]==b["left"] and a["bottom"]<=b["top"] for a,b in zip(items,items[1:]))
            capture(page,name+"-menu")
        assert page.locator("#desktop-nav a[href='ai.html']").count()==int(role in ("teacher","admin"))
        page.click("#theme-trigger")
        page.click("[data-theme-choice=dark]")
        assert page.evaluate("document.documentElement.dataset.theme")=="dark"
        capture(page,name+"-dark")
        page.click("#theme-trigger")
        page.click("[data-theme-choice=light]")
        page.click("#desktop-nav a[href='quizzes.html']")
        page.locator("#quiz-list").wait_for()
        capture(page,name+"-catalog")
        page.fill('input[name=search]',"Quadratic")
        page.click("button[type=submit]")
        page.wait_for_function("document.querySelectorAll('.qx-tile').length===1")
        page.click(".qx-tile h3 a")
        page.locator(".quiz-overview").wait_for()
        capture(page,name+"-overview")
        if role=="guest":
            page.click("#account-link")
            page.locator(".auth-form").wait_for()
            capture(page,name+"-login")
            page.click("#switch")
            page.locator('input[name=name]').wait_for()
            page.click("#switch")
            page.click("#reset")
            assert not page.locator("#qx-password").count()
        else:
            page.click("#start")
            page.locator("#rules-begin").wait_for()
            capture(page,name+"-rules")
            page.click("#desktop-nav a[href='activity.html']")
            page.locator("#activity-list .qx-row").wait_for()
            assert page.locator("[data-tab=jobs]").count()==int(role in ("teacher","admin"))
            capture(page,name+"-activity")
            if role in ("teacher","admin"):
                page.click("#desktop-nav a[href='teaching.html']")
                page.locator("#teaching-list .qx-tile").first.wait_for()
                capture(page,name+"-teaching")
                assert page.locator("[data-quiz-pdf]").count()==4
                page.select_option("[name=lifecycle]","trashed")
                page.get_by_text("Trash is empty").wait_for()
                page.click("[data-tab=results]")
                page.get_by_text("Review",exact=True).wait_for()
                page.click("[data-tab=requests]")
                page.get_by_text("No pending requests").wait_for()
                page.click("a[href='upload.html']")
                page.locator("#create-import-tab").wait_for()
                assert page.locator("#import-save").evaluate("button=>getComputedStyle(button.closest('.editor-actions')).position==='static'")
                capture(page,name+"-editor")
                page.click("#create-blank-tab")
                page.locator("#blank-form").wait_for()
                if width>800:
                    page.click("#qx-more")
                    page.evaluate("tick()")
                    assert not page.locator("#desktop-nav a[href='teaching.html']").is_visible()
        assert not errors,errors
        print("PASS",name,flush=True)
    except Exception:
        print(name,errors,page.locator("body").inner_text()[:320],flush=True)
        raise
    finally:
        page.close()

if __name__=="__main__":
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_EXECUTABLE"))
        for case in [('guest',1366),('teacher',390),('admin',1280),('student',360),('student',768),('guest',320)]:
            check(browser,*case)
        browser.close()
