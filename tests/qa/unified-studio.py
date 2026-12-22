from playwright.sync_api import sync_playwright
from pathlib import Path
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
mock=r"""
const s={epoch:1,authResolved:true,roleResolved:true,accountStatus:"active",user:{uid:"tester",emailVerified:true,email:"tester@example.invalid"},role:"teacher",capabilities:{teach:true,admin:false},profile:{displayName:"Demo"}};
export const getSession=()=>s,watchSession=f=>{queueMicrotask(()=>f(s));return ()=>{}},initFirebase=async()=>{window.authStarts=(window.authStarts||0)+1},logout=async()=>{},errorMessage=e=>e.message;
const threadId="11111111-1111-4111-8111-111111111111";
const data=async(name,x)=>{
if(x.action==="chat.route"){
  window.routeRequests=(window.routeRequests||0)+1;
  if(window.holdRoute){
    await new Promise(resolve=>window.releaseRoute=resolve);
    if(window.holdRoute==="reject")throw Error("Router unavailable");
  }
}
if(x.schema&&window.holdRoute){
  window.starts=(window.starts||0)+1;
  if(window.holdRoute==="failed")throw Object.assign(Error("Request reference: "+x.request_id),
    {code:"functions/internal",details:{reason:"MIMO_NOT_COMPLETED"}});
  return {status:window.holdRoute,threadId,requestId:x.request_id,
    ...(window.holdRoute==="completed"?{reply:"Reply received",saved:true}:{})};
}
if(x.action==="document.source"){
  window.sourceReads=(window.sourceReads||0)+1;
  const parts=["%PDF-1.4\n"],offsets=[];
  const stream="0 0 1 rg 20 20 100 100 re f\n";
  for(const obj of ["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
    ...[1,2].map(i=>"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Resources <<>> /Contents 5 0 R >>"),
    "<< /Length "+stream.length+" >>\nstream\n"+stream+"endstream"]){
    offsets.push(parts.join("").length);
    parts.push(offsets.length+" 0 obj\n"+obj+"\nendobj\n");
  }
  const xref=parts.join("").length;
  parts.push("xref\n0 6\n0000000000 65535 f \n",...offsets.map(n=>String(n).padStart(10,"0")+" 00000 n \n"),
    "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF");
  return {fileName:"Test.pdf",contentType:"application/pdf",base64:btoa(parts.join(""))};
}
if(name==="api"&&x.action==="getQuizDraft"&&x.quizId==="cloud-001"){
  const items=[1,2].map(i=>({itemId:"item_"+i,problemId:"prob_"+i,problemRevisionId:"rev_"+i,points:3}));
  return {data:{draft:{title:"Test",version:4,itemOrder:items.map(r=>r.itemId)},items,
    questions:items.map((r,i)=>({...r,content:{type:"short",answerMode:"auto",statementLatex:i?"Second question":"Find x. [Diagram required]",questionAssetBindings:{}},grading:{acceptedAnswers:["2"]}}))}};
}
if(name==="api"&&x.action==="createAssetUpload")return {data:{assetId:"new-diagram",stagingPath:"local"}};
if(name==="api"&&x.action==="finalizeAssetUpload")return {data:{}};
if(name==="api"&&x.action==="createProblem"){
  window.copied=x;return {data:{problemId:"private",revisionId:"newrev"}};
}
if(name==="api"&&x.action==="getAssetLinks"&&x.context.kind==="quiz_draft")
  return {data:{links:[{assetId:"new-diagram",expiresAt:"2099-01-01T00:00:00Z",url:window.diagramUrl}]}};
if(name==="api"&&x.action==="listMyQuizzes")return {data:{items:[{quizId:"q1",title:"Algebra"},{quizId:"q2",title:"Functions – General Quiz"}]}};
if(name==="api"&&x.action==="saveQuizDraft"){
  (window.saves??=[]).push(x);return {data:{draftVersion:4+window.saves.length}};
}
if(name==="api"&&x.action==="getQuizDraft"&&x.quizId==="q1")return {data:{
  draft:{title:"Algebra",version:4+(window.saves?.length||0),itemOrder:["item_1"],settings:{durationSeconds:1200}},
  items:[{itemId:"item_1",problemId:"problem_1",problemRevisionId:"rev_1",points:1}]}};
if(name==="api"&&x.action==="getQuizDraft")return {data:{draft:{title:"Algebra",version:4,itemOrder:["item_1"]}}};
if(name==="api"&&x.action==="getQuizDraftItems"&&x.itemIds.join()==="item_1")return {data:{items:[{itemId:"item_1",problemId:"problem_1",problemRevisionId:"rev_1",content:{statementLatex:"Solve $x=2$.",questionAssetBindings:{}}}]}};
if(name==="api"&&x.action==="getAssetLinks"&&x.context.kind==="owned_upload"&&x.context.id==="figure17")
  return {data:{links:[{assetId:"figure17",expiresAt:"2099-01-01T00:00:00Z",url:"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="}]}};
if(name==="api")window.unexpectedApi=x.action;
if(name==="mimoQuizPdf"){window.exportArgs=x;if(window.rejectPdf)throw Error("Question 2 · option B: Unsupported command.");return {base64:btoa("%PDF-1.4\n%%EOF"),contentType:"application/pdf"};}
if(x.action==="draft.link")return {threadId};
if(x.action==="chat.related")return {quizzes:[],documents:[],jobs:[],imports:[]};
if(x.action==="chat.route"&&x.message==="Show published Q17 from Algebra quiz")
  return {action:"read",title:"Algebra",number:17,source:"published"};
if(x.action==="chat.route"&&x.message==="Show Q18")return {action:"read",title:"",number:18};
if(x.action==="draft.read"){
  (window.reads??=[]).push(x);
  return {threadId,quiz:{id:"q1",title:"Algebra"},reply:"Saved question "+x.number,
    figures:x.number===17?{source:"published",quizId:"q1",assetIds:["figure17"]}:null};
}
if(x.action==="chat.route"&&x.message==="Set Q1 to 3 points")return {action:"plan",title:"",numbers:[1]};
if(x.action==="draft.plan")return {version:4,ops:[{op:"edit",number:1,points:3}]};
if(x.action==="chat.route"&&x.message==="Find Algebra")return {action:"link",title:"Algebra"};
if(x.action==="chat.route")return {action:"workflow",capability:"math.hint"};
if(x.action==="quiz.plan")return {total:30,minimum:5,maxCalls:7,budgetMicros:350000,
 groups:[{count:30,topic:"Algebra",difficulty:"mixed",type:"open"}],digest:"fixture"};
if(x.action==="quiz.review"&&x.version===16&&!x.allowPartial&&x.requestId===window.approved?.requestId)
 return {threadId,count:30,source:"\\quiztitle{Algebra}\n"+Array.from({length:30},(_,i)=>
  "\\begin{problem}Compute "+i+"+1.\\answer{"+(i+1)+"}\\begin{solution}Add.\\end{solution}\\end{problem}").join("\n")};
if(x.action==="quiz.start"){
 window.approved=x;
 return {status:"running",threadId,requestId:x.requestId,progress:{accepted:24,total:30,calls:4}};
}
if(x.action==="chat.status"&&window.approved?.requestId===x.requestId)
 return {status:"completed",threadId,saved:true,reply:"Quiz review · 30 / 30 questions prepared.",
 progress:{quotaMet:true,accepted:30,total:30,version:16,calls:5}};
if(x.action==="chat.list")return {quizBatches:sessionStorage.getItem("test-batches")==="on",managementVersion:1,autoRoute:true,capabilities:["chat.general","math.solve","math.hint","math.proof_review","quiz.generate","quiz.audit","problem.generate","latex.check","document.discuss","image.understand"],threads:[{id:threadId,pinned:true,title:"Algebra"},{id:"second",title:"Number theory"}]};
if(x.action==="quiz.delete"){window.deletedPreview=x.requestId;return {deleted:true};}
if(x.action==="chat.jobs")return {jobs:window.deletedPreview?[]:[{requestId:"request_example_1234",threadId,status:"attention",createdAt:Date.now(),capability:"quiz.generate",version:4,diagnosticCode:"SUBMISSION_UNKNOWN",accepted:6,total:7,expiresAt:Date.now()+86400000}]};
if(x.action==="chat.get"&&x.threadId.startsWith("2222"))return {thread:{id:x.threadId},linked:{id:"q1",title:"Algebra",version:4},messages:[
 {role:"assistant",capability:"image.understand",content:JSON.stringify({schema:"quizer.diagram.v1",caption:"Radius OA",shapes:[["circle",400,250,150],["line",400,250,550,250],["label",380,260,"O"]]})}
]};
if(x.action==="chat.get")return {thread:{id:threadId},messages:[
 {role:"assistant",capability:"latex.check",content:"Saved\n\\frac{1}{2"},
 {role:"assistant",capability:"latex.check",content:"$x^2$"},
 {role:"assistant",capability:"chat.general",content:"Not checked }"}
]};
if(x.schema&&window.checkDrawing){
 window.drawingTurn=x;
 return {status:"completed",saved:true,threadId,reply:JSON.stringify({schema:"quizer.diagram.v1",caption:"Two circles",shapes:[["circle",250,250,100],["circle",550,250,100]]})};
}
if(x.schema&&window.checkDocument){(window.docTurns??=[]).push(x);return {status:"completed",saved:true,threadId,reply:"Source received"};}
if(x.schema){window.lastPayload=x;return {status:"running",threadId,requestId:x.request_id};}
if(x.action==="chat.status"&&window.lastPayload?.capability==="latex.check")
 return {status:"completed",reply:"A\n😀}",saved:true,threadId};
if(x.action==="chat.status")return {status:"completed",reply:"```tex\n"+String.raw`\quiztitle{Algebra}
\begin{problem}Solve $x=2$.\answer{2}\end{problem}`+"\n```",saved:true,threadId};
if(name==="mimoBatchGetPage")return {page:{questions:[{printed_number:"1",statement_latex:"A saved excerpt",options:[]}]}};
if(name==="mimoBatchList")return {jobs:[{jobId:"a".repeat(64),target:"quiz",state:"ready_review",quizId:"cloud-001",draftStatus:"ready",autoDraft:true,fileName:"Test.pdf",createdAt:new Date().toISOString()}]};
if(name==="mimoBatchStatus"&&window.timeoutFixture)return {jobId:x.jobId,target:"quiz",state:"attention",pageCount:2,completed:1,
  fileName:"Test.pdf",orchestrator:"mimo",pages:[{number:1,state:"completed"},{number:2,runId:"existing",state:"attention",
    error:"MIMO_RUN_FAILED",stage:"tikz_source",diagnosticCode:"provider_timeout_outcome_unknown",retryBlocked:true}]};
if(name==="mimoBatchStatus")return (await data("mimoBatchList",{})).jobs[0];
if(name==="mimoExtractList")return {jobs:[]};
throw Error("unexpected "+name+" "+x.action);
};
export const getFirebaseServices=async()=>({storageSDK:{ref:()=>null,uploadBytesResumable:()=>({on:(a,b,c,done)=>done()})},functionsSDK:{httpsCallable:(f,name)=>async x=>({data:await data(name,x)})}});
"""
dist = Path(__file__).resolve().parents[2] / "dist"
assert (dist / "ai.html").exists(), "Run npm run build first"
with ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=str(dist))) as server, sync_playwright() as p:
 Thread(target=server.serve_forever, daemon=True).start()
 base=f"http://127.0.0.1:{server.server_port}/"
 b=p.chromium.launch(executable_path=os.getenv("CHROMIUM_EXECUTABLE"))
 for width in [390,1280,320]:
  page=b.new_page(viewport=dict(width=width,height=800))
  page.set_default_timeout(5500)
  page.set_default_navigation_timeout(30000)
  errors=[]
  page.on("pageerror",lambda e:errors.append(e))
  page.on("console",lambda m:print(m.type,m.text[:150]) if m.type=="error" and not m.text.startswith("Failed to load") else None)
  page.route("**/*",lambda r:r.fulfill(body=mock,content_type="application/javascript") if 'firebase-client.js' in r.request.url else r.continue_() if r.request.url.startswith(base) else r.abort())
  page.goto(base+"ai.html?thread=22222222-1111-4111-8111-111111111111")
  page.get_by_text("Radius OA",exact=True).wait_for()
  assert page.evaluate("document.documentElement.scrollWidth")<=width
  page.get_by_role("button",name="Use in draft").wait_for()
  with page.expect_download(timeout=12000) as png:
   page.get_by_role("button",name="Download PNG").click()
  assert png.value.path().read_bytes().startswith(b"\x89PNG\r\n\x1a\n")
  page.once("dialog",lambda dialog:dialog.accept("100"))
  page.get_by_role("button",name="Use in draft").click()
  page.wait_for_function("document.querySelector('#ai-chat-photo').files[0]?.type==='image/png'")
  assert page.locator("#ai-prompt").input_value()=="Add this image to question 100 in the linked draft."
  assert page.evaluate("!window.saves && !window.routeRequests && !window.lastPayload")
  page.goto(base+"ai.html")
  page.locator('#ai-choose-mode').wait_for()
  assert page.evaluate('document.documentElement.scrollWidth')<=width
  page.locator('#ai-choose-mode').click()
  assert page.locator('[data-mode=chat]').is_hidden()
  assert page.locator('[data-mode=auto]').is_visible()
  page.locator('[data-mode=auto]').click()
  page.evaluate("window.checkDrawing=true")
  for i,request in enumerate(("iki toxunan çevrə çək","random"),1):
   page.locator("#ai-prompt").fill(request)
   page.locator("#ai-send").click()
   page.get_by_role("img",name="İki toxunan çevrə").nth(i-1).wait_for()
   assert page.evaluate("!window.routeRequests && !window.drawingTurn")
  page.locator("#ai-prompt").fill("mərkəzləri 1,1 və 5,6 olan və radiuskarl 2 və 3 olan iki çevrə çək")
  page.locator("#ai-send").click()
  precise=page.locator("figure").filter(has_text="(1, 1) · r = 2")
  precise.locator("canvas").wait_for()
  precise.get_by_role("button",name="Expand").click()
  page.wait_for_function("document.querySelector('dialog[open] img')?.naturalWidth===1680")
  page.locator("dialog[open] button").first.click()
  with page.expect_download() as out:
   precise.get_by_role("button",name="Download PNG").click()
  assert out.value.path().read_bytes().startswith(b"\x89PNG")
  assert page.evaluate("!window.routeRequests && !window.drawingTurn")
  page.locator("#ai-prompt").fill("Mərkəzləri A və B olan iki çevrə çək")
  page.locator("#ai-send").click()
  page.get_by_role("img",name="Two circles").wait_for()
  assert page.evaluate('!window.routeRequests && window.drawingTurn.capability==="chat.general" && JSON.stringify(window.drawingTurn.inputs).includes("quizer.diagram.v1")')
  page.goto(base+"ai.html")
  page.locator('#ai-choose-mode').wait_for()
  # Pause the network before a workflow has been selected.
  prompt=page.locator("#ai-prompt")
  for outcome in ("completed","reject","failed","cancelled","read"):
   page.evaluate("(v)=>{window.holdRoute=v;window.routeRequests=0;window.starts=0;delete window.releaseRoute}",outcome)
   text="Show Q18" if outcome=="read" else "Give me a hint"
   prompt.fill(text)
   if outcome in ("completed","read"):prompt.press("Enter")
   else:page.locator("#ai-send").click()
   page.wait_for_function("typeof window.releaseRoute==='function'")
   assert prompt.input_value()==""
   bubble=page.locator("#ai-messages .message.user .msg-body")
   assert bubble.all_text_contents()==[text]
   assert page.locator("#ai-messages #ai-pending-reply").is_visible()
   assert not page.locator("#ai-chat-form .ai-reply-progress").count()
   assert page.locator("#ai-send").is_disabled()
   assert page.evaluate("document.documentElement.scrollWidth")<=width
   next_text=text if outcome=="read" else "My next draft"
   prompt.fill(next_text)
   prompt.press("Enter")
   page.evaluate("releaseRoute()")
   page.wait_for_function("!document.querySelector('#ai-chat-form').hasAttribute('aria-busy')")
   assert prompt.input_value()==next_text
   assert page.evaluate("window.routeRequests") == 1
   assert page.evaluate("window.starts") == (0 if outcome in ("reject","read") else 1)
   assert bubble.all_text_contents()==[text]
   assert not page.locator("#ai-pending-reply").count()
   if outcome=="failed":
    assert page.locator("#ai-status").inner_text()=="Xəta baş verdi. Yenidən cəhd edin."
   if outcome in ("reject","failed","cancelled"):
    prompt.fill("")
    page.get_by_role("button",name="Restore text",exact=True).click()
    assert prompt.input_value()==text
   else:
    assert page.locator(".message.assistant .msg-body").count()==1
   page.locator('#ai-new-chat').evaluate("(button)=>button.click()")
  page.evaluate("window.holdRoute='reject';delete window.releaseRoute")
  prompt.fill("Restore automatically")
  prompt.press("Enter")
  page.wait_for_function("typeof window.releaseRoute==='function'")
  page.evaluate("releaseRoute()")
  page.wait_for_function("!document.querySelector('#ai-chat-form').hasAttribute('aria-busy')")
  assert prompt.input_value()=="Restore automatically"
  assert not page.locator("#ai-messages .message").count()
  page.evaluate("delete window.holdRoute;delete window.reads")
  for n,text in [(17,"Show published Q17 from Algebra quiz"),(18,"Show Q18")]:
   page.locator('#ai-prompt').fill(text)
   page.locator('#ai-send').click()
   page.get_by_text("Saved question "+str(n),exact=True).first.wait_for()
   page.wait_for_function("!document.querySelector('#ai-chat-form').hasAttribute('aria-busy')")
  page.wait_for_function("""document.querySelector('img[alt="Question diagram 1"]')?.naturalWidth===1""")
  assert page.evaluate("reads[0].quizId==='q1' && reads[0].source==='published'")
  assert page.evaluate("reads[1].threadId && !('quizId' in reads[1]) && !('source' in reads[1])")
  page.evaluate("window.routeRequests=0")
  for text,n,quiz in [("general functions problem 5",5,"q2"),("Algebra quizinin 3-cü sualını göstər",3,"q1")]:
   prompt.fill(text)
   page.locator("#ai-send").click()
   page.get_by_text("Saved question "+str(n),exact=True).first.wait_for()
   page.wait_for_function("!document.querySelector('#ai-chat-form').hasAttribute('aria-busy')")
   assert page.evaluate("reads.at(-1).quizId")==quiz
   assert page.evaluate("window.routeRequests")==0
  assert page.evaluate("!window.saves && !window.lastPayload")
  assert not page.locator('#draft-link').count()
  page.locator('#ai-prompt').fill('Find Algebra')
  page.locator('#ai-send').click()
  page.locator('#draft-link a').wait_for()
  assert page.locator('#draft-link a').get_attribute("href")=="upload.html?id=q1"
  assert page.evaluate('document.documentElement.scrollWidth')<=width
  accept=lambda dialog:dialog.accept()
  page.on("dialog",accept)
  page.locator('#ai-prompt').fill('Set Q1 to 3 points')
  page.locator('#ai-send').click()
  page.get_by_text("Undo edit",exact=True).click(timeout=5000)
  page.wait_for_function("window.saves?.length===2")
  page.remove_listener("dialog",accept)
  assert page.evaluate("saves.map(x=>[x.expectedDraftVersion,x.upsertItems[0].points])")==[[4,3],[5,1]]
  route_count=page.evaluate('window.routeRequests')
  page.locator('#ai-prompt').fill('/hint Just a hint')
  page.locator('#ai-send').click()
  page.wait_for_function("window.lastPayload?.capability==='math.hint'")
  assert page.evaluate("window.routeRequests")==route_count
  page.wait_for_function("!document.querySelector('#ai-chat-form').hasAttribute('aria-busy')")
  page.locator('#ai-new-chat').evaluate("(button)=>button.click()")
  page.evaluate("delete window.lastPayload")
  # A fresh conversation should route without manually selecting Auto.
  page.locator('#ai-prompt').fill('Give me a hint')
  page.locator('#ai-send').click()
  page.wait_for_function("window.lastPayload !== undefined")
  assert page.evaluate("lastPayload.capability")=="math.hint"
  page.wait_for_function("!document.querySelector('#ai-chat-form').hasAttribute('aria-busy')")
  page.locator('#ai-new-chat').evaluate("(button)=>button.click()")
  assert page.locator('#ai-send').is_enabled()
  page.locator('#ai-choose-mode').click()
  page.locator('[data-mode=quiz]').click()
  page.locator('#ai-prompt').fill('Generate 30 questions on algebra')
  page.locator('#ai-send').click()
  page.locator("#ai-pending-reply .ai-reply-progress-label").filter(has_text="Running").wait_for()
  page.get_by_text("Preview quiz",exact=True).wait_for()
  page.get_by_text("1 / 30 distinct questions · 29 missing",exact=True).wait_for()
  page.once("dialog",lambda d:d.dismiss())
  page.get_by_text("Preview quiz",exact=True).click()
  assert "ai.html" in page.url
  assert page.evaluate('lastPayload.capability')=='quiz.generate'
  expected=r"\quiztitle{Algebra}"+"\n"+r"\begin{problem}Solve $x=2$.\answer{2}\end{problem}"
  page.evaluate("""Object.defineProperty(navigator,"clipboard",{value:{writeText:async text=>{
    if(window.denyCopy)throw Error('denied');
    window.copied=text;
  }}})""")
  copy=page.get_by_role("button",name="Copy TeX",exact=True)
  copy.click()
  page.get_by_text("TeX copied.",exact=True).wait_for()
  assert page.evaluate("window.copied")==expected
  page.evaluate("window.denyCopy=true")
  copy.click()
  manual=page.get_by_label("Generated TeX source")
  assert manual.input_value()==expected
  assert manual.evaluate("(e)=>e.selectionStart===0 && e.selectionEnd===e.value.length")
  assert page.evaluate("document.documentElement.scrollWidth")<=width
  page.get_by_text('Edit',exact=True).first.click()
  assert page.locator('#ai-prompt').input_value()=='Generate 30 questions on algebra'
  page.get_by_text('Cancel edit').click()
  assert page.locator('.ai-latex-report').count()==0
  page.locator('#ai-choose-mode').click()
  page.locator('[data-mode=latex]').click()
  page.locator('#ai-prompt').fill("Check this formula")
  page.locator('#ai-send').click()
  page.get_by_role("button",name="Line 2, column 2 · Unexpected }",exact=True).click()
  assert page.locator('.ai-latex-report mark').text_content()=="}"
  page.reload()
  page.get_by_role("button",name="Line 2, column 9 · Missing closing }",exact=True).press("Enter")
  assert page.locator('.ai-latex-report mark').text_content()=="{"
  assert page.locator('.ai-latex-report mark').evaluate("m=>m.previousSibling.length")==14
  assert page.locator('.ai-latex-report').count()==2
  assert page.locator('.ai-latex-report[open]').count()==1
  assert page.locator('.ai-latex-report[open] pre').text_content()=="Saved\n\\frac{1}{2"
  page.locator('.ai-latex-report:not([open]) summary').click()
  page.get_by_text("$x^2$",exact=True).last.wait_for()
  assert page.evaluate('document.documentElement.scrollWidth')<=width
  if width<=760: page.locator('#app [data-act=sidebar]').first.click()
  page.get_by_role("button",name="Find in conversation").click()
  search=page.locator("#ai-find")
  search.fill("E")
  assert page.locator("#ai-find-count").text_content()=="1 / 2"
  search.press("Enter")
  assert "Not checked" in page.locator(".ai-found").inner_text()
  search.press("Shift+Enter")
  assert "Saved" in page.locator(".ai-found").inner_text()
  search.fill(r"\frac")
  assert page.locator("#ai-find-count").text_content()=="1 / 1"
  search.fill("absent")
  assert page.locator("#ai-find-count").text_content()=="No matches"
  assert page.evaluate("document.documentElement.scrollWidth")<=width
  search.press("Escape")
  assert not search.is_visible()
  if width<=760: page.locator('#app [data-act=sidebar]').first.click()
  page.locator('#ai-tab-history').click()
  page.locator('.usage-summary').wait_for()
  assert page.locator('.usage-summary strong').all_text_contents()==['1','1','0']
  assert not page.locator('.usage-history').evaluate('(el)=>el.open')
  page.locator('.usage-history summary').click()
  page.get_by_text('Quiz imports and exports').wait_for()
  assert not page.locator('#ai-document-archive').is_visible()
  page.locator('.ai-history-job').nth(1).wait_for()
  assert page.locator('.ai-history-job').count()==2
  page.get_by_text("Submission unconfirmed.",exact=False).first.wait_for()
  if width==390:
   page.get_by_role("button",name="Job actions",exact=True).first.click()
   page.get_by_role("button",name="Review saved questions",exact=True).wait_for()
   page.once("dialog",lambda d:d.dismiss())
   page.get_by_role("button",name="Delete preview",exact=True).click()
   assert not page.evaluate("window.deletedPreview")
   page.get_by_role("button",name="Job actions",exact=True).first.click()
   page.once("dialog",lambda d:d.accept())
   page.get_by_role("button",name="Delete preview",exact=True).click()
   page.wait_for_function("window.deletedPreview==='request_example_1234' && document.querySelectorAll('.ai-history-job').length===1")
  page.get_by_placeholder('Search jobs').fill('Test.pdf')
  assert page.locator('.ai-history-job').count()==1
  page.locator('[data-phase="active"].mini-btn').click()
  assert page.locator('.ai-history-job').count()==0
  page.locator('[data-phase="all"].mini-btn').click()
  assert page.evaluate('document.documentElement.scrollWidth')<=width
  if width<=760: page.locator('#app [data-act=sidebar]').first.click()
  page.locator('#ai-tab-jobs').click()
  page.locator('#studio-history .job-select').first.click()
  page.get_by_text('Open quiz',exact=True).wait_for()
  assert page.locator('a[href="upload.html?id=cloud-001"]').count()==1
  downloads=[]
  page.on("download",lambda d:downloads.append(d))
  page.get_by_role("button",name="Compare with quiz").click()
  page.locator(".document-columns canvas").wait_for(timeout=15000)
  page.get_by_text("Missing diagram",exact=True).wait_for()
  left,right=page.locator(".document-columns>section").all()
  if width>760: assert left.bounding_box()["x"] < right.bounding_box()["x"]
  else: assert left.bounding_box()["y"] < right.bounding_box()["y"]
  assert page.evaluate("document.documentElement.scrollWidth")<=width
  page.get_by_role("button",name="Next PDF page").click()
  page.locator('canvas[aria-label="Original PDF page 2"]').wait_for()
  page.locator(".document-columns").get_by_text("Next",exact=True).click()
  page.get_by_text("Second question",exact=True).wait_for()
  page.locator(".document-columns").get_by_text("Previous",exact=True).click()
  with page.expect_file_chooser() as chooser:
   page.get_by_text("Add diagram",exact=True).click()
  import base64
  png=page.evaluate('window.diagramUrl=document.querySelector(".document-columns canvas").toDataURL()')
  chooser.value.set_files(dict(name="diagram.png",mimeType="image/png",buffer=base64.b64decode(png.split(",")[1])))
  page.get_by_role("button",name="Save diagram").click()
  page.get_by_text("Diagram saved to this private draft.",exact=True).wait_for()
  assert page.evaluate('copied.content.questionAssetBindings["missing-diagram-1.png"]')=="new-diagram"
  assert page.evaluate('saves.at(-1).upsertItems[0].itemId')=="item_1"
  page.get_by_text("Back to document",exact=True).click()
  page.get_by_text("Preview original",exact=True).click()
  page.locator(".ai-original-preview canvas").wait_for()
  assert page.evaluate("window.sourceReads")==1 and len(page.context.pages)==1 and not downloads
  page.get_by_text("Hide original",exact=True).click()
  page.evaluate("window.timeoutFixture=true")
  page.get_by_role("button",name="Refresh status",exact=True).click()
  page.get_by_text("Page 2 · Writing TikZ",exact=False).wait_for()
  assert page.get_by_role("button",name="Retry",exact=True).count()==0
  page.get_by_role("button",name="Review available pages").click()
  page.get_by_role("button",name="Open page",exact=True).wait_for()
  if width==390:
   page.evaluate('async()=>{ window.rejectPdf=true;const mod=await import("./js/services/quiz-pdf.js"); await mod.openQuizPdf("quiz_saved"); }')
   sheet=page.locator(".quizer-print-dialog")
   sheet.get_by_role("button",name="Download PDF",exact=True).click()
   sheet.get_by_text("Question 2 · option B",exact=False).wait_for()
   assert sheet.get_by_role("button",name="Download PDF",exact=True).is_enabled()
   sheet.get_by_role("button",name="Close",exact=True).click()
   page.evaluate("window.rejectPdf=false")
  with page.expect_download() as dl:
   page.evaluate('async()=>{ const mod=await import("./js/services/quiz-pdf.js"); await mod.openQuizPdf("quiz_saved"); }')
   page.locator(".quizer-print-dialog").get_by_role("button",name="Download PDF",exact=True).click()
  assert dl.value.suggested_filename=="Algebra.pdf"
  assert page.evaluate('window.exportArgs')==dict(quizId="quiz_saved",draftVersion=4)
  assert not page.evaluate("window.unexpectedApi"),page.evaluate("window.unexpectedApi")
  page.locator(".quizer-print-dialog").get_by_text("Close",exact=True).click()
  page.evaluate("window.checkDocument=true")
  page.locator('#ai-job-result').get_by_role("button",name="Add to chat",exact=True).first.click()
  remove=page.get_by_role("button",name="Remove document")
  remove.wait_for()
  assert not page.evaluate("window.docTurns")
  for index in (1,2):
   page.locator('#ai-prompt').fill("Discuss this excerpt "+str(index))
   page.locator('#ai-send').click()
   page.wait_for_function(f"window.docTurns?.length==={index} && !document.querySelector('#ai-chat-form').hasAttribute('aria-busy')")
  assert page.evaluate('window.docTurns.every(x=>x.capability==="chat.general"&&JSON.stringify(x.inputs).includes("A saved excerpt"))')
  remove.click()
  page.locator("#ai-chat-photo").set_input_files(dict(name="Notes.txt",mimeType="text/plain",buffer=b"A"*1600+b"Second part"))
  page.get_by_label("Text section").select_option("1")
  page.locator('#ai-prompt').fill("Summarise my notes")
  page.locator('#ai-send').click()
  page.wait_for_function("window.docTurns.length===3 && !document.querySelector('#ai-chat-form').hasAttribute('aria-busy')")
  assert page.evaluate('JSON.stringify(window.docTurns[2].inputs).includes("Second part")')
  remove.click()
  page.evaluate("window.checkDocument=false")
  page.wait_for_function("!document.querySelector('#ai-chat-form').hasAttribute('aria-busy')")
  page.locator('#ai-new-chat').evaluate("(button)=>button.click()")
  page.locator('#ai-prompt').fill("What is 2 + 2?")
  page.locator('#ai-send').click()
  page.get_by_role("button",name="Use in quiz").first.wait_for()
  page.locator('.message.user [data-quiz-source]').click()
  page.locator('.message.assistant [data-quiz-source]').click()
  assert page.locator('#quiz-sources').inner_text().startswith('2 selected')
  page.locator('#ai-prompt').fill('Use both questions. Correct the wording.')
  page.locator('#ai-send').click()
  page.locator("#ai-pending-reply .ai-reply-progress-label").filter(has_text="Running").wait_for()
  page.get_by_text("Preview quiz",exact=True).wait_for()
  assert page.evaluate("lastPayload.capability")=="quiz.generate"
  assert page.evaluate("lastPayload.inputs[1].refs.map(x=>x.role)")==["user","assistant"]
  page.get_by_role("button",name="Revise quiz").last.click()
  page.locator('#ai-prompt').fill('Change only question 2.')
  page.locator('#ai-send').click()
  page.wait_for_function("lastPayload.inputs[0].value==='Change only question 2.'")
  assert page.evaluate("lastPayload.inputs[1].refs.length")==1
  assert page.evaluate("lastPayload.inputs[1].refs[0].role")=="assistant"
  page.get_by_text("Preview quiz",exact=True).nth(1).wait_for()
  assert not errors, errors
  assert page.evaluate('document.documentElement.scrollWidth')<=width
  if width==390:
   page.evaluate('sessionStorage.setItem("test-batches","on")')
   page.goto(base+"ai.html")
   page.locator("#ai-choose-mode").click()
   page.locator("[data-mode=quiz]").click()
   page.locator("#ai-prompt").fill("Generate 30 questions on algebra")
   confirmations=[]
   page.once("dialog",lambda d:(confirmations.append(d.message),d.dismiss()))
   page.locator("#ai-send").click()
   page.wait_for_function("!document.querySelector('#ai-chat-form').hasAttribute('aria-busy')")
   assert not page.evaluate("window.approved || window.lastPayload")
   assert "5 planned calls" in confirmations[0] and "$0.350000" in confirmations[0]
   page.locator("#ai-prompt").fill("Generate 30 questions on algebra")
   page.once("dialog",lambda d:d.accept())
   page.locator("#ai-send").click()
   page.get_by_text("24/30 prepared",exact=False).first.wait_for()
   page.get_by_text("Preview quiz",exact=True).wait_for()
   assert page.evaluate("approved.digest==='fixture' && !window.lastPayload")
   page.route("**/upload.html?artifact=*",lambda r:r.fulfill(body="<main>Review handoff</main>",content_type="text/html"))
   page.get_by_text("Preview quiz",exact=True).click()
   page.wait_for_url("**/upload.html?artifact=*")
   row=page.evaluate('JSON.parse(sessionStorage.getItem("quizer.artifact."+new URLSearchParams(location.search).get("artifact")))')
   assert row["uid"]=="tester" and row["threadId"].startswith("11111111") and row["source"].count(r"\begin{problem}")==30
   assert not errors, errors
  print('PASS',width,page.evaluate('document.documentElement.scrollWidth'))
  page.close()
 b.close()
 server.shutdown()
