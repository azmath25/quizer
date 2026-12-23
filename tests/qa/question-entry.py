"""Exercise the built editor with simulated private uploads and versioned draft saves."""
import os
from pathlib import Path
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright

mock=r"""
const s={epoch:1,authResolved:true,roleResolved:true,accountStatus:"active",user:{uid:"tester",emailVerified:true,email:"tester@example.invalid"},role:"teacher",capabilities:{teach:true,admin:false},profile:{displayName:"Demo"}};
export const getSession=()=>s,watchSession=f=>{queueMicrotask(()=>f(s));return ()=>{}},initFirebase=async()=>{},logout=async()=>{},errorMessage=e=>e.message;
let seq=0;
const draft=window.draft={title:"Test",description:"",subject:"",difficulty:"",itemOrder:[],version:1,
  settings:{durationSeconds:1200,shuffleQuestions:false,shuffleOptions:false,allowBack:true,penalty:0,passFailEnabled:false,passPercentage:50,scoreRelease:"immediate",solutionRelease:"manual"}};
const items=new Map(),problems=new Map();
window.questions=()=>draft.itemOrder.map(id=>({...items.get(id),...problems.get(items.get(id).problemId)}));
function rpc(x){
  switch(x.action){
    case "createQuiz":draft.title=x.title;return {quizId:"quiz1"};
    case "getQuizDraft":return {quiz:{title:draft.title,draftVersion:draft.version,version:draft.version},draft,items:[...items.values()],questions:questions()};
    case "getQuizDraftItems":return {items:questions().filter(r=>x.itemIds.includes(r.itemId))};
    case "createProblem":{
      const problemId="p"+ ++seq;
      problems.set(problemId,{content:x.content,grading:x.grading});
      return {problemId,revisionId:"rev"+seq};
    }
    case "createAssetUpload":return {assetId:"ink_1",stagingPath:"test"};
    case "finalizeAssetUpload":return {};
    case "getAssetLinks":return {links:[]};
    case "saveQuizDraft":{
      if(draft.version!==x.expectedDraftVersion)throw Error("Stale save");
      const itemIdMap={};
      for(const row of x.upsertItems||[]){
        const id=row.itemId||("slot"+ ++seq);
        if(!row.itemId){itemIdMap[row.clientKey]=id;draft.itemOrder.push(id);}
        items.set(id,{...row,itemId:id});
      }
      if(x.itemOrder)draft.itemOrder=x.itemOrder;
      draft.version++;
      return {itemIdMap,draftVersion:draft.version,version:draft.version,itemOrder:draft.itemOrder};
    }
    default: throw Error("Unexpected "+x.action);
  }
}
export const getFirebaseServices=async()=>({storageSDK:{ref:()=>null,uploadBytesResumable:(_,file)=>({on:(a,b,c,done)=>{window.inkSize=file.size;done()}})},functionsSDK:{httpsCallable:()=>async x=>({data:{data:structuredClone(rpc(x))}})}});
"""

dist=Path(__file__).resolve().parents[2]/"dist"
with ThreadingHTTPServer(("127.0.0.1",0),partial(SimpleHTTPRequestHandler,directory=str(dist))) as server,sync_playwright() as p:
    Thread(target=server.serve_forever,daemon=True).start()
    base=f"http://127.0.0.1:{server.server_port}/"
    browser=p.chromium.launch(executable_path=os.getenv("CHROMIUM_EXECUTABLE"))
    for width in [1280,390]:
        page=browser.new_page(viewport={"width":width,"height":820})
        errors=[]
        page.on("pageerror",lambda exc:errors.append(str(exc)))
        page.set_default_timeout(8000)
        page.route("**/*",lambda r:r.fulfill(body=mock,content_type="application/javascript") if "firebase-client.js" in r.request.url else r.continue_() if r.request.url.startswith(base) else r.abort())
        page.goto(base+"upload.html")
        page.locator("#create-blank-tab").click()
        page.locator('#blank-form [name=title]').fill("Test")
        page.locator("#blank-form button").click()
        dialog=page.locator("dialog[open]")
        prompt=dialog.locator("[name=prompt]")
        prompt.fill("Choose a number. A) 1 B) 2 C) 3 D) 4 E) 5")
        dialog.locator("[data-split]").click()
        assert dialog.locator("[data-choice]").count()==5
        dialog.locator("[name=key]").select_option(label="C")
        dialog.locator("[name=points]").fill("3")
        dialog.get_by_text("Save & next",exact=True).click()
        dialog.get_by_text("Add question 2",exact=True).wait_for()
        assert prompt.input_value()==""
        assert page.evaluate('questions()[0].grading.correctOptionId===questions()[0].content.options[2].id')
        dialog.get_by_text("Handwrite or draw",exact=True).click()
        canvas=dialog.locator("canvas")
        canvas.scroll_into_view_if_needed()
        box=canvas.bounding_box()
        page.mouse.move(box["x"]+15,box["y"]+15)
        page.mouse.down()
        page.mouse.move(box["x"]+64,box["y"]+45,steps=10)
        page.mouse.up()
        dialog.get_by_text("Save draft",exact=True).click()
        dialog.wait_for(state="hidden")
        assert page.evaluate('inkSize>0 && Object.values(questions()[1].content.questionAssetBindings)[0]==="ink_1"')
        page.locator("[data-move]").last.click()
        dialog.locator("[name=position]").fill("1")
        dialog.get_by_text("Move",exact=True).click()
        page.locator("[data-replace]").last.click()
        prompt.fill("Replacement")
        dialog.get_by_text("Save draft",exact=True).click()
        dialog.wait_for(state="hidden")
        assert page.evaluate('questions()[1].content.statementLatex==="Replacement" && questions()[1].points===3')
        page.locator("[data-text-edit]").last.click()
        assert prompt.input_value()=="Replacement"
        prompt.fill("Legacy\nA) a\nB) b\nC) c\nD) d\nE) e")
        dialog.locator("[data-split]").click()
        dialog.get_by_text("Save draft",exact=True).click()
        dialog.wait_for(state="hidden")
        assert page.evaluate('questions()[1].content.options.length===5 && questions()[1].content.answerMode==="manual" && !questions()[1].grading.correctOptionId')
        assert page.evaluate("document.documentElement.scrollWidth")<=width
        assert not errors,errors
        print("PASS",width)
        page.close()
    browser.close()
    server.shutdown()
