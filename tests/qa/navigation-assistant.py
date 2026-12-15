"""Run after npm run build. Use an isolated shell with a stub teacher session and Firebase callables."""
from playwright.sync_api import sync_playwright
from pathlib import Path
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
import os
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*args): pass
with ThreadingHTTPServer(("127.0.0.1",0),partial(Handler,directory=str(Path(__file__).resolve().parents[2] / "dist"))) as srv,sync_playwright() as pw:
 Thread(target=srv.serve_forever,daemon=True).start()
 base=f"http://127.0.0.1:{srv.server_port}/"
 b=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_EXECUTABLE"))
 pg=b.new_page(reduced_motion="reduce")
 errors=[]
 pg.on("pageerror",lambda e:errors.append(str(e)))
 pg.set_default_timeout(12000)
 mock='''const s={authResolved:true,roleResolved:true,user:{uid:"demo",emailVerified:true},role:"teacher",profile:{},accountStatus:"active",capabilities:{teach:true,admin:true,ai:true}};export const getSession=()=>s,watchSession=fn=>fn(s),errorMessage=e=>e.message,getFirebaseServices=async()=>({functionsSDK:{httpsCallable:(_,name)=>async x=>{
    if(name==="mimoExtractStart"){
      window.fileSent=x.fileName;
      await new Promise(resolve=>window.releaseFile=resolve);
      return {data:{jobId:"a".repeat(64)}};
    }
    if(name==="mimoExtractStatus")return {data:{state:"completed",page:{}}};
    if(x.action==="chat.route")return {data:{action:"workflow",capability:"math.solve"}};
    if(x.action==="chat.cancel"){window.cancelled=x.requestId;return {data:{status:"cancelled"}};}
    if(x.action==="chat.status")return {data:{status:"running"}};
    if(!x.request_id)throw Error("Unexpected call");
    window.calls=(window.calls||0)+1;
    window.request=x.request_id;
    if(window.fail)throw Error("Request failed");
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
 pg.route("**/*",serve)
 pg.goto(base+"index.html")
 pg.wait_for_selector(".brand-icon svg",timeout=12000)
 pg.wait_for_function("Array.from(document.styleSheets).some(s=>s.href?.includes('math.css'))",timeout=8000)
 pg.locator(".ai-dock").wait_for()
 pg.locator(".ai-dock .ai-fab").first.click()
 pg.wait_for_function("Array.from(document.styleSheets).some(s=>s.href?.includes('assistant.css'))")
 # Inspect both menu layouts and the popup at enlarged text sizes.
 for width in [320,360,375,380,390,412,460,461,760,768,1024,1280]:
  pg.set_viewport_size({"width":width,"height":650})
  for scale in [1,1.25]:
   issue=pg.evaluate("""scale=>{
    document.documentElement.style.setProperty('--text-scale',scale);
    const get=s=>document.querySelector(s), rect=s=>get(s).getBoundingClientRect();
    const toggle=get(innerWidth<=760?".q-mobile-toggle":".q-nav-toggle");
    for(const expanded of [false,true]){
     if(expanded)toggle.click();
     const b=rect('.brand'),q=rect('.q-nav-primary a:nth-child(2)'),ctrl=rect('.header-controls'),home=rect('.q-nav-primary a');
     if(rect('.brand-icon svg').width<20||ctrl.x<q.right-.1||home.x<b.right-.1||
       Math.abs(b.y+b.height/2-ctrl.y-ctrl.height/2)>8||document.documentElement.scrollWidth>innerWidth||
       innerWidth>=380&&!rect('.logo-face').width)return 'header';
     if(get('.q-nav-extra').hidden===expanded)return 'menu';
     if(expanded)toggle.click();
    }
    const panel=rect('.ai-panel'),close=rect('[data-ai=close]'),send=rect('.ai-row button[type=submit]');
    if(panel.x<0||panel.right>innerWidth||panel.bottom>innerHeight||panel.y<0||
      close.right>panel.right||send.right>panel.right||rect('.ai-log').height<70||
      rect('.ai-head strong').right>rect('.ai-head-actions').x)return 'assistant';
   }""",scale)
   assert not issue,(width,scale,issue)
  if os.getenv("QUIZER_SCREENSHOTS") and width in [320,390,1280]:
   pg.screenshot(path=f"../panel{width}.png")
 pg.locator(".q-nav-toggle").click()
 assert pg.locator('#desktop-nav [href*="#jobs"]').count()==0
 pg.locator('#desktop-nav a[href="activity.html"]').click()
 pg.wait_for_url(base+"activity.html")
 pg.locator('.q-nav-extra a[aria-current="page"]').wait_for()
 assert pg.locator('.q-nav-toggle').get_attribute("aria-expanded")=="true"
 pg.locator(".q-nav-toggle").click()
 pg.reload()
 pg.locator(".q-nav-toggle").wait_for()
 assert pg.locator('.q-nav-extra').is_hidden()
 field=pg.locator(".ai-row textarea")
 field.fill("Hold this reply")
 pg.evaluate("window.hold=true")
 field.press("Enter")
 pg.wait_for_function("!!window.finish")
 assert field.input_value()==""
 field.fill("My next question")
 field.press("Escape")
 assert pg.locator(".ai-panel").is_hidden()
 pg.locator(".q-nav-toggle").focus()
 pg.evaluate("window.finish()")
 pg.wait_for_function("!document.querySelector('.ai-composer').hasAttribute('aria-busy')")
 assert pg.evaluate("document.activeElement.matches('.q-nav-toggle')")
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
 pg.get_by_text("Request failed",exact=True).wait_for()
 assert field.input_value()=="My next question"
 assert pg.evaluate("window.calls===3")
 pg.evaluate("window.fail=false;window.run=false")
 pg.on("dialog",lambda d:d.accept("1") if d.type=="prompt" else d.accept())
 picker=pg.locator('.ai-row input[type=file]')
 picker.set_input_files({"name":"one.pdf","mimeType":"application/pdf","buffer":b"%PDF-1.4"})
 field.press("Enter")
 pg.wait_for_function("!!window.releaseFile")
 picker.set_input_files({"name":"next.png","mimeType":"image/png","buffer":b"test"})
 field.fill("Second attachment")
 pg.evaluate("window.releaseFile()")
 pg.wait_for_function("!document.querySelector('.ai-composer').hasAttribute('aria-busy')")
 assert pg.evaluate('window.fileSent==="one.pdf" && window.calls===4')
 assert field.input_value()=="Second attachment"
 assert pg.locator(".ai-files .ai-chip span").text_content()=="next.png"
 # Real bundled MathJax, including the SVG renderer's noundefined behavior.
 pg.locator(".ai-files [data-rm]").click()
 pg.wait_for_function("!!window.MathJax?.typesetPromise")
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
 assert pg.evaluate("window.calls===8")
 assert not errors,errors
 print("PASS header, menu persistence, assistant layout, focus, draft, cancellation, no retry and real MathJax")
 b.close()
 srv.shutdown()
