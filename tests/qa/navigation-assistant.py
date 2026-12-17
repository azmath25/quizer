"""Run after npm run build. Use an isolated shell with a stub teacher session and Firebase callables."""
from playwright.sync_api import sync_playwright
from pathlib import Path
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
import os
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*args): pass
with ThreadingHTTPServer(("127.0.0.1",0),partial(Handler,directory=str(Path(os.environ.get("QUIZER_DIST",Path(__file__).resolve().parents[2] / "dist"))))) as srv,sync_playwright() as pw:
 Thread(target=srv.serve_forever,daemon=True).start()
 base=f"http://127.0.0.1:{srv.server_port}/"
 b=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_EXECUTABLE"))
 pg=b.new_page(reduced_motion="reduce")
 errors=[]
 pg.on("pageerror",lambda e:errors.append(str(e)))
 pg.set_default_timeout(12000)
 mock='''const s={authResolved:true,roleResolved:true,user:{uid:"demo",emailVerified:true},role:"teacher",profile:{},accountStatus:"active",capabilities:{teach:true,admin:true,ai:true}};export const getSession=()=>s,watchSession=fn=>fn(s),errorMessage=e=>e.message,getFirebaseServices=async()=>({functionsSDK:{httpsCallable:(_,name)=>async x=>{
    if(name!=="mimoAiHub")throw Error("Unexpected callable: "+name);
    if(x.action==="chat.route"){
      (window.routes??=[]).push(x);
      if(window.readQuestion)return {data:{action:"read",number:5,title:""}};
      return {data:{action:"workflow",capability:"math.solve"}};
    }
    if(x.action==="draft.read")return {data:{threadId:"11111111-1111-4111-8111-111111111111",
      reply:"\\\\includegraphics{problem_05_graph.png} How many solutions?",figures:{quizId:"quiz1",source:"published",assetIds:["asset1"]}}};
    if(x.action==="chat.cancel"){window.cancelled=x.requestId;return {data:{status:"cancelled"}};}
    if(x.action==="chat.status")return {data:{status:"running"}};
    if(!x.request_id)throw Error("Unexpected call");
    window.calls=(window.calls||0)+1;
    window.request=x.request_id;window.lastTurn=x;
    if(window.fail)throw Object.assign(Error("Run ID: "+window.request),{code:"functions/internal",details:{reason:"MIMO_INVALID_RESPONSE"}});
    if(window.hold)await new Promise(resolve=>window.finish=resolve);
    return {data:window.run?{status:"running",progress:{accepted:3,total:10}}:
      {status:"completed",reply:window.answer||"Hello",saved:true,threadId:"11111111-1111-4111-8111-111111111111"}};
 }}}),initFirebase=async()=>{};'''
 def serve(r):
  url=r.request.url
  if not url.startswith(base):return r.abort()
  if "js/firebase-client.js" in url:return r.fulfill(body=mock,content_type="application/javascript")
  if "js/app.js" in url:return r.fulfill(body='import {mountShell} from "./components/shell.js";mountShell({showAssistant:true})',content_type="application/javascript")
  r.continue_()
 pg.add_init_script("""(()=>{
    window.captureCalls=0;
    if(navigator.mediaDevices)navigator.mediaDevices.getDisplayMedia=()=>{window.captureCalls++;throw Error("unexpected capture")};
 })()""")
 pg.route("**/*",serve)
 pg.goto(base+"index.html")
 pg.wait_for_selector(".qx-logo img",timeout=12000)
 pg.wait_for_function("Array.from(document.styleSheets).some(s=>s.href?.includes('system.css'))",timeout=8000)
 pg.locator(".ai-dock").wait_for()
 pg.locator(".ai-dock .ai-fab").first.click()
 pg.wait_for_function("Array.from(document.styleSheets).some(s=>s.href?.includes('assistant.css'))")
 # Inspect both menu layouts and the popup at enlarged text sizes.
 for width in [320,360,375,380,390,412,460,461,760,768,1024,1280]:
  pg.set_viewport_size({"width":width,"height":650})
  for scale in [1,1.25]:
   pg.evaluate("scale=>document.documentElement.style.setProperty('--text-scale',scale)",scale)
   trigger=pg.locator("#qx-menu" if width<=800 else "#qx-more")
   for expanded in [False,True]:
    if trigger.get_attribute("aria-expanded")!=str(expanded).lower():
     trigger.click()
    nav=pg.locator("#desktop-nav a[href='activity.html']")
    assert nav.is_visible()==expanded,(width,scale,expanded)
    if expanded:
     assert pg.locator("#desktop-nav a[href='index.html']").is_visible()
     assert pg.locator("#desktop-nav a[href='quizzes.html']").is_visible()
    assert pg.evaluate("""()=>{
      const bounds=s=>document.querySelector(s).getBoundingClientRect()
      const brand=bounds('.qx-logo'),tools=bounds('.qx-tools')
      return bounds('.qx-logo img').width>=20&&brand.right<=tools.left+1&&
        Math.abs(brand.y+brand.height/2-tools.y-tools.height/2)<=8&&document.documentElement.scrollWidth<=innerWidth
    }"""),(width,scale,expanded)
   issue=pg.evaluate("""scale=>{
    const rect=s=>document.querySelector(s).getBoundingClientRect();
    const panel=rect('.ai-panel'),close=rect('[data-ai=close]'),send=rect('.ai-row button[type=submit]');
    if(panel.x<0||panel.right>innerWidth||panel.bottom>innerHeight||panel.y<0||
      close.right>panel.right||send.right>panel.right||rect('.ai-log').height<70||
      rect('.ai-head strong').right>rect('.ai-head-actions').x)return 'assistant';
   }""",scale)
   assert not issue,(width,scale,issue)
  if os.getenv("QUIZER_SCREENSHOTS") and width in [320,390,1280]:
   pg.screenshot(path=f"../panel{width}.png")
 assert pg.locator('#desktop-nav [href*="#jobs"]').count()==0
 pg.locator('#desktop-nav a[href="activity.html"]').click()
 pg.wait_for_url(base+"activity.html")
 pg.locator('#desktop-nav a[aria-current="page"]').wait_for()
 assert pg.locator('#qx-more').get_attribute("aria-expanded")=="true"
 pg.locator("#qx-more").click()
 pg.reload()
 pg.locator("#qx-more").wait_for()
 assert pg.locator('#desktop-nav a[href="activity.html"]').is_hidden()
 field=pg.locator(".ai-row textarea")
 field.fill("Hold this reply")
 pg.evaluate("window.hold=true")
 field.press("Enter")
 pg.wait_for_function("!!window.finish")
 assert field.input_value()==""
 field.fill("My next question")
 field.press("Escape")
 assert pg.locator(".ai-panel").is_hidden()
 pg.locator("#qx-more").focus()
 pg.evaluate("window.finish()")
 pg.wait_for_function("!document.querySelector('.ai-composer').hasAttribute('aria-busy')")
 assert pg.evaluate("document.activeElement.matches('#qx-more')")
 pg.locator(".ai-dock .ai-fab").first.click()
 assert field.input_value()=="My next question"
 assert "thread=1111" in pg.locator("[data-ai=open-studio]").get_attribute("href")
 pg.evaluate("window.hold=false;window.run=true")
 field.press("Enter")
 pg.get_by_text("3 / 10 questions ready").wait_for()
 pg.locator("[data-ai=stop]").click()
 pg.get_by_text("Request stopped.").wait_for()
 assert pg.evaluate("window.cancelled===window.request && window.calls===2")
 assert field.input_value()=="My next question"
 pg.evaluate("window.fail=true")
 field.press("Enter")
 retry="Xəta baş verdi. Yenidən cəhd edin."
 pg.get_by_text(retry,exact=True).wait_for()
 assert pg.evaluate("!document.querySelector('.ai-log').textContent.includes(window.request)")
 assert field.input_value()=="My next question"
 assert pg.evaluate("window.calls===3")
 pg.evaluate("window.fail=false;window.run=false")
 assert pg.locator('#ai-assistant input[type=file],#ai-assistant select,.ai-attach,.ai-pixel-fab,[data-ai="snip"]').count()==0
 assert pg.locator('.ai-head .ai-tag').inner_text()=="Auto"
 # Escape restores the same draft. Drag over real typeset math under the panel.
 scissors=pg.locator('.ai-head [data-ai="snip-page"]')
 scissors.click()
 pg.locator(".snip-page-layer").wait_for()
 assert not pg.locator(".ai-panel").is_visible()
 pg.keyboard.press("Escape")
 pg.locator(".ai-panel").wait_for()
 assert field.input_value()=="My next question"
 pg.evaluate(r"""async()=>{
   const el=document.createElement("p");
   el.id="snip-test";
   el.style.cssText="position:fixed;right:80px;top:200px;z-index:40;background:white;padding:8px;margin:0";
   el.textContent="Solve \\(x^2=9\\)";
   document.body.append(el);
   const {typeset}=await import("./js/components/math-content.js");
   await typeset(el);
 }""")
 pg.locator("#snip-test mjx-container svg").first.wait_for()
 box=pg.locator("#snip-test").bounding_box()
 scissors.click()
 pg.locator(".snip-page-layer").wait_for()
 pg.mouse.move(box["x"],box["y"])
 pg.mouse.down()
 pg.mouse.move(box["x"]+box["width"],box["y"]+box["height"],steps=6)
 pg.mouse.up()
 preview=pg.locator(".ai-clip-preview")
 preview.wait_for()
 assert r"\(x^2=9\)" in preview.inner_text(),preview.inner_text()
 pg.get_by_role("button",name="Add to message",exact=True).click()
 pg.wait_for_function("document.querySelector('.ai-row textarea').value.includes('x^2=9')")
 assert field.input_value().startswith("My next question")
 assert pg.evaluate("window.captureCalls===0 && window.calls===3 && window.routes.length===3")
 field.press("Enter")
 pg.wait_for_function("window.calls===4 && !document.querySelector('.ai-composer').hasAttribute('aria-busy')")
 assert pg.evaluate("""window.lastTurn.capability==='math.solve' && window.lastTurn.inputs.length===1 &&
   window.lastTurn.inputs[0].type==='text' && !window.routes.some(r=>r.attachmentKind)""")
 def send_math(question,answer):
  before=pg.locator(".ai-msg.user").count()
  pg.evaluate("s=>window.answer=s",answer)
  field.fill(question)
  field.press("Enter")
  pg.wait_for_function("""n=>document.querySelectorAll('.ai-msg.user').length>n &&
    !document.querySelector('.ai-composer').hasAttribute('aria-busy')""",arg=before)
  pg.locator(".ai-msg.assistant").last.locator(".qa-message-source").wait_for(state="attached")
  assert pg.evaluate("[...MathJax.startup.document.math].every(m=>m.typesetRoot?.isConnected)")
 pg.set_viewport_size({"width":390,"height":670})
 send_math(r"Sual $x^2$ və \(\frac{1}{n}\)",r"""**Cavab** $\sqrt{2}$.
\[\int_0^1 t^2\,dt=\frac{1}{3}\]
$$\begin{array}{|c|c|}\hline x&y\\\hline 1&2\\\hline\end{array}$$""")
 assert pg.locator(".ai-msg.user").last.locator("mjx-container svg").count()==2
 answer=pg.locator(".ai-msg.assistant").last
 assert answer.locator("mjx-container svg").count()==3
 assert answer.locator('[data-mml-node="mtable"]').count()==1
 assert pg.locator(".ai-log .qa-message-source[open]").count()==0
 pg.evaluate("window.firstFormula=document.querySelector('.ai-msg.user mjx-container')")
 send_math(r"\begin{align*}x&=2\\y&=4\end{align*}",r"\begin{array}{cc}1&2\\3&4\end{array}")
 assert pg.locator(".ai-msg.user").last.locator("mjx-container svg").count()==1
 assert answer.locator('[data-mml-node="mtable"]').count()==1
 assert pg.evaluate("window.firstFormula.isConnected")
 send_math(r"\[\frac{1}{2\]",r"\[\notarealcommand{x}\]")
 assert pg.locator(".ai-msg.user").last.locator("details[open] code").text_content()==r"\[\frac{1}{2\]"
 assert answer.locator("details[open] code").text_content()==r"\[\notarealcommand{x}\]"
 send_math("Long formula",r"\["+"+".join(["x_{n}"]*32)+r"\]")
 for width in [320,390,1280]:
  pg.set_viewport_size({"width":width,"height":650})
  assert pg.locator('.ai-log').evaluate("el=>el.scrollWidth<=el.clientWidth")
  assert answer.locator('mjx-container').evaluate("el=>el.scrollWidth>el.clientWidth")
 assert pg.evaluate("window.calls===8 && window.routes.length===8 && window.captureCalls===0")
 pg.evaluate("window.readQuestion=true")
 field.fill("Show question 5")
 field.press("Enter")
 diagram=pg.get_by_role("link",name="View diagram in AI Studio")
 diagram.wait_for()
 assert "thread=1111" in diagram.get_attribute("href")
 assert "includegraphics" not in answer.inner_text() and not answer.locator("img").count()
 # Upgrade an existing session without exposing an old reference or replaying a request.
 pg.evaluate("""()=>{
   const key="mathquiz.assistant.mimo.v1.demo",saved=JSON.parse(sessionStorage.getItem(key));
   saved.messages.push({role:"user",text:"Request reference: own words",confirmed:true},
     {role:"assistant",error:true,confirmed:false,text:"Mimo did not complete this run. Request reference: old-id"},
     {role:"user",text:"Interrupted",confirmed:false,requestId:"pending-id-1234567890"});
   sessionStorage.setItem(key,JSON.stringify(saved));
 }""")
 pg.reload()
 pg.get_by_text("Nəticə hələ məlum deyil. Bir az gözləyin.",exact=True).wait_for()
 assert pg.get_by_text(retry,exact=True).count()==2
 assert pg.get_by_text("Request reference: own words",exact=True).count()==1
 assert all(value not in pg.locator(".ai-log").inner_text() for value in ["old-id","pending-id-1234567890"])
 assert pg.evaluate("!window.calls")
 # Ask AI must reuse the same popup and route the selected problem as text.
 pg.evaluate("""async()=>{
   const {openAskAIPopup}=await import("./js/components/ask-ai-popup.js");
   openAskAIPopup({title:"Ask AI · Problem 5",context:"Solve x + 2 = 5"});
 }""")
 assert pg.locator("#ai-assistant").count()==1
 assert pg.locator(".ai-context-body").text_content()=="Solve x + 2 = 5"
 field.fill("Give me a hint")
 field.press("Enter")
 pg.wait_for_function("window.calls===1 && !document.querySelector('.ai-composer').hasAttribute('aria-busy')")
 assert pg.evaluate("""window.routes.length===1 && window.lastTurn.thread_id===null &&
   window.lastTurn.inputs.length===2 && window.lastTurn.inputs[1].name==='context' &&
   window.lastTurn.inputs[1].value==='Solve x + 2 = 5' && window.captureCalls===0""")
 assert not errors,errors
 print("PASS header, Auto popup, permission-free snip, drafts, cancellation, no retry, real MathJax and linked diagram")
 b.close()
 srv.shutdown()
