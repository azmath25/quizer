"""Verify the remaining eight React routes in the built app without network access."""
import os
import runpy
from pathlib import Path
from playwright.sync_api import sync_playwright

ui = runpy.run_path(str(Path(__file__).with_name("interface.py")))
fixture = """
const problem={id:"p1",title:"One equation",ownerId:"tester",ownerDisplayName:"Taylor Demo",
 latestRevisionId:"rev1",revisionNumber:1,bankVisibility:"private",tags:[],subject:"Algebra",version:1};
const content={type:"open",answerMode:"auto",statementLatex:"Solve $2x=6$.",options:[],
 defaultPoints:2,questionAssetBindings:{},revisionNumber:1};
const grading={acceptedAnswers:["3"],solutionAssetBindings:{},explanationLatex:"Divide by two."};
if(x.action==="resolveJoinLink")data=rows[0];
if(x.action==="requestQuizAccess")data={accessStatus:"pending"};
if(x.action==="updateProfile"){
 if(x.expectedVersion!==s.profile.version)throw Error("Stale profile");
 if(window.failSave)throw Error("Test outage");
 data={...s.profile,version:s.profile.version+1};
 if(x.displayName)data.displayName=x.displayName;
 if(x.preferences)data.preferences=x.preferences;
 s.profile=data;
}
if(x.action==="listStars" && teacher)data={items:Array.from({length:6},(_,i)=>({
 ref:"p:"+i,title:"Problem "+(i+1),subject:"Algebra",href:"problems.html?id="+i
}))};
if(x.action==="getUploadUsage")data={finalizedBytes:0,limitBytes:10485760};
if(x.action==="listProblems")data={items:x.lifecycle==="trashed"?[]:[problem]};
if(x.action==="getProblem")data={problemId:"p1",revisionId:"rev1",problem,content,grading};
if(x.action==="saveProblemRevision"){
 sessionStorage.savedVersion="rev2";
 data={problemId:"p1",revisionId:"rev2",version:2};
}
if(location.search.includes("slot=q1")&&x.action==="getProblem"&&sessionStorage.savedVersion){
 data.revisionId="rev2";
 data.problem.version=2;
 data.content.statementLatex="Solve $2x=12$.";
}
if(x.action==="saveQuizDraft"){
 if(!sessionStorage.failedOnce){sessionStorage.failedOnce="1";throw Error("Test outage")}
 data={version:2};
}
if(x.action==="createProblem")data={problemId:"p2",revisionId:"rev2",version:1,revisionNumber:1};
if(x.action==="getQuizDraft")data={
 quiz:{...rows[0],visibility:"public",accessMode:"open",version:1},
 draft:{description:"First draft",itemOrder:["q1"],version:1,settings:{durationSeconds:1800}},
 items:[{itemId:"q1",problemId:"p1",problemRevisionId:sessionStorage.slotRevision||"rev1",points:2}]};
if(x.action==="getQuizStatistics")data={uniqueParticipants:0,completed:0,pending:0,averagePercentage:null};
if(["getAdminAttempt","getAttemptResult"].includes(x.action)){
 const hidden=location.search.includes("hidden"),active=location.search.includes("active");
 data={attempt:{...attempt,quizId:"a",quizRevisionId:"r1",canGrade:teacher,order:["q1"],
 status:active?"active":"submitted",gradeState:active?"not_started":"final",
 scoreVisible:!hidden&&!active,submittedAt:active?null:"2026-12-01T12:03:00Z",
 lastSavedAt:"2026-12-01T12:02:00Z",
 totals:{score:2,possible:2,correct:1,incorrect:0,partial:0,skipped:0,pending:0,percentage:100},
 settings:{passFailEnabled:true,passPercentage:60}},items:[],totalItems:0,nextOffset:null};
}
"""
ui["intercept"].__globals__["stub"] = ui["stub"].replace(
    "let data={items:[]};", "let data={items:[]};"+fixture
).replace('profile:{displayName:', 'profile:{version:1,uid:"tester",email:"test@example.invalid",emailVerified:true,displayName:')


def check(browser, width, role):
    page = browser.new_page(viewport={"width": width, "height": 870}, service_workers="block")
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(7500)
    page.route("**/*", ui["intercept"])
    page.add_init_script(f"window.role='{role}';window.reads=[];localStorage.setItem('mathquiz.tour.v1.tester','1')")

    def capture(name):
        ui["capture"](page, f"routes-{width}-{role}-{name}")
        # A page can fit the viewport while filters are squeezed behind other controls.
        assert page.locator(".qx-toolbar").evaluate_all("""bars => bars.every(bar => {
          const boxes = [...bar.querySelectorAll("input:not([type=checkbox]), select, button")]
            .map(n => n.getBoundingClientRect()).filter(r => r.width);
          return [...bar.querySelectorAll(".field input, select")].every(n => n.offsetWidth >= 135) &&
            boxes.every((a,i) => boxes.slice(i+1).every(b =>
              a.right <= b.left+1 || b.right <= a.left+1 || a.bottom <= b.top+1 || b.bottom <= a.top+1));
        })"""), name
        assert not errors, errors

    def visit(path, selector):
        page.goto(ui["base"] + path)
        page.locator(selector).first.wait_for()
        capture(path.split(".")[0])

    def actions():
        return page.evaluate("reads.map(x=>x.action)")

    def tab(key, selector):
        page.click(f'main [data-tab="{key}"]')
        page.locator(selector).first.wait_for()
        assert page.get_attribute(f'main [data-tab="{key}"]', 'aria-selected') == 'true'
        capture(key)

    try:
        visit("profile.html", "#logout")
        assert page.locator("main #logout").count() == 1
        if role == 'student':
            page.get_by_text("Star a problem during a quiz to save it here.").wait_for()
            assert not page.locator('main a[href="problems.html"], #usage, main a[href="admin.html"]').count()
            visit("access.html?token=fixture", 'main textarea[name=message]')
            page.fill('main textarea[name=message]', 'Please add me')
            page.click('main form button')
            page.get_by_text("Your request is awaiting teacher approval.").wait_for()
            assert actions().count("requestQuizAccess") == 1
            visit("results.html?id=t", "#attempt-pdf")
            assert page.locator("#retry").count() == 1
            assert page.locator("#release-score,#terminate").count() == 0
            assert page.locator(".result-verdict--pass").count() == 1
            page.click("#refresh-result")
            page.wait_for_function("reads.filter(x=>x.action==='getAttemptResult').length===2")
            visit("results.html?id=hidden", ".score-ring--pending")
            assert not page.locator(".result-verdict,#retry,#ask-ai-summary,.result-summary .stat").count()
            assert "100%" not in page.inner_text(".result-summary")
            print("PASS", width, "access, student actions, score visibility and refresh")
            return
        page.locator("#usage-meter").wait_for()
        assert page.locator('main a[href="admin.html"],main a[href="ai.html"]').count() == 2
        assert page.locator("#star-count").inner_text() == "6"
        assert page.locator("#profile-stars li").count() == 4
        page.click("[data-expand-stars]")
        assert page.locator("#profile-stars li").count() == 6
        page.locator("[data-unstar]").last.click()
        assert page.locator("#star-count").inner_text() == "5"
        page.click("[data-expand-stars]")
        assert actions().count("listStars") == actions().count("setStar") == 1
        assert not page.locator("#profile-form").is_visible()
        page.click("#edit-name")
        name = page.locator('#profile-form [name=displayName]')
        name.fill("Not saved")
        name.press("Escape")
        page.click("#edit-name")
        assert name.input_value() == "Taylor Demo"
        name.fill("Sam Lee")
        page.click("#profile-form [type=submit]")
        page.locator("#profile-form").wait_for(state="hidden")
        assert page.inner_text("#profile-display-name") == "Sam Lee"
        choices = page.locator('input[name=textScale]')
        preview = page.locator(".appearance-preview p")
        save = page.locator("#appearance-form button")
        assert choices.count() == 3 and choices.first.is_checked() and save.is_disabled()
        choices.first.press("ArrowRight")
        assert choices.nth(1).is_checked() and preview.evaluate("p=>getComputedStyle(p).fontSize") == "18px"
        choices.last.check()
        assert preview.evaluate("p=>getComputedStyle(p).fontSize") == "20px"
        assert page.evaluate("getComputedStyle(document.documentElement).fontSize") == "16px"
        assert actions().count("updateProfile") == 1
        if width == 320:
            page.evaluate("window.failSave=true")
            save.click()
            page.locator("#appearance-form .notice.error").wait_for()
            assert save.is_enabled() and choices.last.is_checked()
            assert page.evaluate("getComputedStyle(document.documentElement).fontSize") == "16px"
            page.evaluate("window.failSave=false")
        save.click()
        page.get_by_text("Text size saved.").wait_for()
        assert page.evaluate("reads.filter(x=>x.action==='updateProfile').at(-1).preferences.textScale") == 1.25
        assert page.evaluate("getComputedStyle(document.documentElement).fontSize") == "20px"
        assert save.is_disabled()
        capture("profile-large")
        choices.first.check()
        assert preview.evaluate("p=>getComputedStyle(p).fontSize") == "16px"
        assert page.evaluate("getComputedStyle(document.documentElement).fontSize") == "20px"
        visit("guide.html", "#print-guide")
        assert page.locator("main pre").count() >= 2
        visit("admin.html", "#users-list")
        page.locator('main [data-tab="users"]').press('ArrowRight')
        page.locator("#admin-panel .history-feed").wait_for()
        tab('content', '#content-list')
        tab('jobs', '#jobs-list')
        tab('users', '#users-list')
        assert not {"listUsers", "listActivity", "adminListContent", "listJobs"}.intersection(actions())
        visit("quiz-manage.html?id=a", "#publish")
        assert "2" in page.inner_text(".stat-grid")
        tab('access', '#participants-load')
        assert page.locator('[name=accessMode]').input_value() == 'open'
        tab('results', '#results-load')
        tab('history', '#history-load')
        expensive = {"listQuizRevisions","listAccessRequests","listJoinLinks","listQuizAttempts",
                     "getQuizStatistics","getQuizHistory"}
        assert not expensive.intersection(actions()), actions()
        page.click("#history-load")
        page.wait_for_function("reads.some(x=>x.action==='getQuizHistory')")
        tab("results","#results-load")
        page.click("#results-load")
        page.locator("#statistics .stat").first.wait_for()
        assert actions().count("listQuizAttempts") == 1
        tab('content','#publish')
        visit("results.html?id=active", "#terminate")
        assert not page.locator("#attempt-pdf,#release-score,#retry,#ask-ai-summary").count()
        visit("problems.html", "[data-card=p1]")
        page.check("[data-select=p1]")
        page.locator("#selection-panel").wait_for()
        assert page.locator(".bank-layout > *").count() == 2
        capture("selected")
        page.uncheck("[data-select=p1]")
        page.click('[data-view="trash"]')
        page.locator("[data-card=p1]").wait_for(state="detached")
        page.click('main a[href="problem-edit.html"]')
        page.locator("#problem-form").wait_for()
        page.fill('#problem-form [name=title]', 'Equation')
        page.fill('[name=statementLatex]', 'Solve $2x=6$.')
        page.select_option('[name=mode]', 'choice')
        page.click('#add-choice')
        assert page.locator('.choice-edit-list input[type=radio]').count() == 3
        page.select_option('[name=mode]', 'auto')
        page.fill('[name=acceptedAnswers]', '3')
        capture('problem-edit')
        page.evaluate("dispatchEvent(new Event('pagehide'))")
        assert page.evaluate("Object.keys(localStorage).some(k=>k.startsWith('mathquiz.draft.tester.problem.'))")
        page.click('#problem-form button[type=submit]')
        page.wait_for_url('**/problem-edit.html?id=p2')
        page.click('#problem-form button[type=submit]')
        page.get_by_text('Already saved · no changes').wait_for()
        assert not page.evaluate("Object.keys(localStorage).some(k=>k.startsWith('mathquiz.draft.tester.problem.'))")
        assert actions().count("createProblem") == 1 and "saveProblemRevision" not in actions()
        visit("problem-edit.html?id=p1&quiz=a&slot=q1", "#problem-form")
        page.fill('[name=statementLatex]', 'Solve $2x=12$.')
        page.click('#problem-form button[type=submit]')
        page.get_by_text("Problem saved · draft update pending", exact=True).wait_for()
        assert actions().count("saveProblemRevision") == 1 and actions().count("saveQuizDraft") == 1
        if width == 320:
            # Another editor picked a different revision while our write was failing.
            page.evaluate("sessionStorage.slotRevision='unrelated'")
            page.click('#problem-form button[type=submit]')
            page.get_by_text("A different revision is now in the draft.", exact=False).wait_for()
            assert actions().count("saveQuizDraft") == 1
            page.evaluate("sessionStorage.slotRevision='rev1'")
        if width == 1280:
            # A lost acknowledgement must not trigger another write.
            page.evaluate("sessionStorage.slotRevision='rev2'")
        if width == 390:
            page.reload()
            page.locator("#save-state").filter(has_text="retry the draft update").wait_for()
        page.click('#problem-form button[type=submit]')
        page.get_by_text("Saved to Firebase", exact=True).wait_for()
        assert actions().count("saveProblemRevision") == int(width != 390)
        assert actions().count("saveQuizDraft") == (2 if width == 320 else 1)
        assert page.evaluate("reads.filter(x=>x.action==='saveQuizDraft').at(-1).upsertItems") == [
            {"itemId":"q1", "problemId":"p1", "problemRevisionId":"rev2", "points":2}]
        assert not page.evaluate("Object.keys(localStorage).some(k=>k.startsWith('mathquiz.draft.tester.slot.'))")
        assert not errors, errors
        print("PASS", width, "guide, profile, admin, lazy management, grading, bank, editor and partial saves")
    except Exception:
        print(page.url, errors, page.locator("body").inner_text()[:600], actions()[-12:])
        raise
    finally:
        page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_EXECUTABLE"))
        for width in (390, 320, 1280):
            for role in ("admin", "student"):
                check(browser, width, role)
        browser.close()
