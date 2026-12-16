"""Chromium smoke test for the real web SDK and local callable handler only."""
import os
import base64
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

errors=[]
BASE = "http://127.0.0.1:4173/"
def route_request(route):
    url = urlsplit(route.request.url)
    if url.hostname=="127.0.0.1" and url.port in (4173,5001,9099,8080,9199):
        route.continue_()
    elif url.hostname=="www.gstatic.com" and url.path.startswith("/firebasejs/"):
        cache = os.environ.get("FIREBASE_SDK_MIRROR")
        if cache:
            route.fulfill(path=str(Path(cache)/Path(url.path).name),content_type="text/javascript",headers={"Access-Control-Allow-Origin":"*"})
        else:
            route.continue_()
    else:
        route.abort()

def login(browser, role, width):
    page=browser.new_page(viewport={"width":width,"height":840})
    page.route("**/*",route_request)
    page.set_default_timeout(12000)
    page.add_locator_handler(page.locator(".tour [data-skip]"),lambda button:button.click())
    page.on("pageerror",lambda e: errors.append(str(e)[:170]))
    page.on("console",lambda m:print("error",m.text[:125],flush=True) if m.type=="error" and not m.text.startswith("Failed to load") else None)
    page.goto(BASE+"login.html")
    page.locator('[name="email"]').fill(role+"@example.test")
    page.locator('[name="password"]').fill("Testing123!")
    page.locator('form button.primary').click()
    page.wait_for_url(lambda u:"login.html" not in u)
    page.evaluate("""async()=>{window.readSession=(await import('/js/firebase-client.js')).getSession;}""")
    page.wait_for_function("""role=>{const s=window.readSession();
      return s.roleResolved && s.role===role && s.user?.emailVerified===true}""",arg=role)
    print("PASS",role,"sign in at",width,flush=True)
    return page

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv("CHROMIUM_EXECUTABLE"))
    teacher=login(browser,"teacher",390)
    teacher.goto(BASE+"upload.html?id="+os.environ["QA_QUIZ"])
    teacher.locator("#quiz-form").wait_for()
    print("PASS teacher opens draft",flush=True)
    saves=[]
    def on_request(request):
        if request.method=="POST" and request.url.endswith("/api"):
            data=request.post_data_json["data"]
            if data.get("action")=="saveQuizDraft":
                saves.append(data)
    teacher.on("request",on_request)
    save=teacher.locator("#quiz-form button[type=submit]")
    save.click()
    teacher.get_by_text("Already saved · no changes",exact=True).wait_for()
    assert not saves
    title=teacher.locator("#quiz-form [name=title]")
    updated="Connected QA quiz" if title.input_value()!="Connected QA quiz" else "Connected QA title"
    title.fill(updated)
    save.click()
    teacher.locator("#save-state").filter(has_text="Draft saved · version").wait_for()
    assert len(saves)==1 and saves[0].get("patch")=={"title":updated},saves
    print("PASS unchanged save 0 writes, title save 1 patch",flush=True)
    student=login(browser,"student",320)
    student.goto(BASE+"results.html?id="+os.environ["QA_ATTEMPT"])
    student.locator(".result-summary").wait_for()
    assert student.locator("#quiz-form").count()==0
    pdf = student.locator("#attempt-pdf")
    pdf.wait_for()
    pdf_calls=[]
    def submitted_pdf(route):
        pdf_calls.append(route.request.post_data_json["data"])
        route.fulfill(json={"result":{"contentType":"application/pdf",
            "base64":base64.b64encode(b"%PDF-1.7\n%%EOF").decode()}},
            headers={"Access-Control-Allow-Origin":BASE.rstrip("/")})
    student.route("**/europe-west1/mimoQuizPdf",submitted_pdf)
    with student.expect_download() as generated:
        pdf.click()
    assert generated.value.suggested_filename.endswith(".pdf")
    assert pdf_calls==[{"attemptId":os.environ["QA_ATTEMPT"]}]
    print("PASS submitted attempt PDF download with mocked compiler",flush=True)
    denial=student.evaluate("""async quizId=>{
      try{await (await import('/js/services/api.js')).api('getQuizDraft',{quizId})}
      catch(e){return e.details?.reason||e.code}
    }""",os.environ["QA_QUIZ"])
    assert denial in ("ROLE_REQUIRED","functions/permission-denied"),denial
    print("PASS student opens own result and cannot read teacher draft",flush=True)
    admin=login(browser,"admin",1280)
    def rpc(page,action,**fields):
        return page.evaluate("""async ([action,fields])=>(await import("/js/services/api.js")).api(action,fields)""",[action,fields])
    def change_access(enabled):
        info=rpc(admin,"getAiAccess",targetUid="qa_teacher")
        rpc(admin,"setAiAccess",targetUid="qa_teacher",enabled=enabled,expectedVersion=info["version"],reason="Local browser verification")
        teacher.wait_for_function("""expected=>window.readSession().capabilities.ai===expected""",arg=enabled)
        assert title.input_value()=="Unsaved title"
        menu = teacher.locator("#qx-menu")
        if menu.is_visible() and menu.get_attribute("aria-expanded") == "false":
            menu.click()
        assert bool(teacher.locator('a[href="ai.html"]:visible').count())==enabled
    teacher.evaluate("""async()=>{window.readSession=(await import("/js/firebase-client.js")).getSession;}""")
    title.fill("Unsaved title")
    change_access(False)
    change_access(True)
    print("PASS live admin revocation and restoration preserve unsaved teacher edits",flush=True)
    image={"name":"completely-different.png","mimeType":"image/png","buffer":base64.b64decode(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=")}
    def pick(target):
        with teacher.expect_file_chooser() as chooser:
            target.click()
        chooser.value.set_files(image)
    teacher.on("dialog",lambda d:d.accept())
    teacher.goto(BASE+"upload.html")
    source=teacher.locator("#latex-source")
    tex=r"\quiztitle{Geometry}\begin{problem}Find the angle. \includegraphics{triangle.png}\answer{30}\end{problem}"
    source.fill(tex)
    teacher.locator("#preview-source").click()
    teacher.locator('[data-import-tab="preview"]').click()
    pick(teacher.locator("#import-preview .preview-replace").first)
    teacher.locator('#import-preview img[alt="triangle.png"]').first.wait_for()
    assert source.input_value()==tex and teacher.locator("#import-save").is_enabled()
    first_url=teacher.locator("#import-preview img").first.get_attribute("src")
    pick(teacher.locator("#import-preview .problem-image img").first)
    teacher.wait_for_function("url=>document.querySelector('#import-preview img')?.src!==url",arg=first_url)
    teacher.locator('#import-preview img[alt="triangle.png"]').first.wait_for()
    assert source.input_value()==tex
    print("PASS missing and existing images use the original TeX alias",flush=True)
    geometry=os.environ["QA_GEOMETRY"]
    teacher.goto(BASE+"upload.html?id="+geometry)
    teacher.locator('[data-editor-tab="preview"]').click()
    diagram=teacher.locator('#editor-preview .preview-replace img').first
    diagram.wait_for()
    teacher.locator("#preview-jump").select_option("0")
    assert teacher.locator("#editor-preview [data-position='0']").first.is_visible()
    def snapshot():
        return rpc(teacher,"getQuizDraft",quizId=geometry,includeContent=True)
    before=snapshot()
    key=before["draft"]["itemOrder"][0]
    def question():
        return rpc(teacher,"getQuizDraftItems",quizId=geometry,itemIds=[key])["items"][0]
    original=question()
    pick(diagram)
    teacher.locator("[data-undo-diagrams]").click()
    assert len(saves)==1
    pick(diagram)
    teacher.locator("[data-undo-diagrams]").wait_for()
    teacher.locator('[data-editor-tab="edit"]').click()
    teacher.locator("#quiz-form button[type=submit]").click()
    teacher.locator("#save-state").filter(has_text="Draft saved · version").wait_for(timeout=30000)
    after=snapshot()
    assert after["draft"]["version"]==before["draft"]["version"]+1
    assert teacher.locator("#save-state").inner_text().endswith(str(after["draft"]["version"]))
    assert len(saves)==2 and len(saves[-1]["upsertItems"])==1
    assert before["draft"]["itemOrder"]==after["draft"]["itemOrder"]
    assert before["quiz"]["publishedRevisionId"]==after["quiz"]["publishedRevisionId"]
    row=question()
    assert row["problemId"]!=next(x for x in before["items"] if x["itemId"]==key)["problemId"]
    assert row["content"]["questionAssetBindings"]["triangle.png"]!=original["content"]["questionAssetBindings"]["triangle.png"]
    assert row["content"]["statementLatex"]==original["content"]["statementLatex"]
    assert row["grading"]["acceptedAnswers"]==original["grading"]["acceptedAnswers"]
    teacher.reload()
    teacher.locator('[data-editor-tab="preview"]').click()
    diagram.wait_for()
    teacher.locator("#preview-jump").select_option("0")
    assert teacher.locator("#editor-preview [data-position='0']").first.is_visible()
    assert question()["content"]["questionAssetBindings"]==row["content"]["questionAssetBindings"]
    print("PASS replace, undo, save one quiz slot, reload and retain published revision",flush=True)
    student.evaluate("""async()=>{await (await import('/js/firebase-client.js')).logout()}""")
    student.wait_for_url(BASE+"index.html")
    student.wait_for_function("""async()=>!(await import('/js/firebase-client.js')).getSession().user""")
    print("PASS student sign out",flush=True)
    assert not errors,errors
    browser.close()
