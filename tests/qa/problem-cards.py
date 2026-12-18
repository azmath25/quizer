"""Check actual bank cards with local teacher data and no live services."""
import os, runpy
from pathlib import Path
from playwright.sync_api import sync_playwright
ui=runpy.run_path(str(Path(__file__).with_name("interface.py")))
ui["intercept"].__globals__["stub"]=ui["stub"].replace('let data={items:[]};','''let data={items:[]};
 if(x.action==="listProblems")data={items:[{id:"prb_52",latestRevisionId:"r1",ownerId:"tester",title:"Equations – General Quiz — 15",subject:"Mathematics",difficulty:"Intermediate",revisionNumber:1,bankVisibility:"private"}]};
 if(x.action==="getProblem")data={problemId:"prb_52",revisionId:"r1",content:{type:"choice",statementLatex:"If the equation has no solution, what is the value of b?",options:["0","1","2","−3"].map((textLatex,id)=>({id:String(id),textLatex}))},grading:{correctOptionId:"2",explanationLatex:"Example explanation."}};
''')
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv("CHROMIUM_EXECUTABLE"))
    for width,theme in [(360,"dark"),(320,"light"),(1280,"light")]:
        page=browser.new_page(viewport=dict(width=width,height=840),service_workers="block")
        page.set_default_timeout(4500)
        page.route("**/*",ui["intercept"])
        page.add_init_script("window.role='teacher';window.reads=[];localStorage.setItem('mathquiz.tour.v1.tester','1')")
        page.goto(ui["base"]+"problems.html")
        card=page.locator("[data-card]").first
        card.scroll_into_view_if_needed()
        card.locator(".ready").wait_for()
        page.evaluate("(v)=>{document.documentElement.dataset.theme=v}",theme)
        if width==320:page.evaluate("document.documentElement.style.setProperty('--text-scale','1.25')")
        if folder:=os.getenv("SCREEN_DIR"):card.screenshot(path=f"{folder}/bank{width}.png")
        assert "prb_" not in card.inner_text()
        book=card.locator("[data-solve]")
        assert book.inner_text().strip()==""
        book.click()
        card.get_by_text("Example explanation.").wait_for()
        assert "Solution" not in card.inner_text()
        book.click()
        card.locator(".q-action-trigger").click()
        menu=page.locator(".q-action-panel")
        assert menu.get_by_text("Copy LaTeX").is_visible()
        menu.get_by_text("Details").click()
        card.locator("[data-flip]").click()
        card.locator("[data-select]").check()
        assert page.locator("#selection-panel").is_visible()
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        print("PASS",width)
        page.close()
    browser.close()
