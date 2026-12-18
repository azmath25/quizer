"""Offline check of shared SPA navigation, session and retained AI workspace."""
import os
import runpy
from pathlib import Path
from playwright.sync_api import sync_playwright

ui = runpy.run_path(str(Path(__file__).with_name("interface.py")))
thread = "11111111-1111-4111-8111-111111111111"
mock = ui["stub"].replace("initFirebase=async()=>{}", "initFirebase=async()=>{window.authStarts=(window.authStarts||0)+1}").replace(
    'profile:{displayName:', 'profile:{uid:"tester",email:"test@example.invalid",emailVerified:true,displayName:'
).replace(
    "window.reads.push(x);", f'''
    window.reads.push(x);
    if(x.action==="chat.list")return {{data:{{threads:[{{id:"{thread}",title:"Saved chat",updatedAt:"2026-12-01"}}]}}}};
    if(x.action==="chat.get")return {{data:{{messages:[{{id:"m1",role:"assistant",content:"A saved answer."}}],hasMore:false}}}};
    '''
)
ui["intercept"].__globals__["stub"] = mock

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_EXECUTABLE"))
    for width in (390, 1280):
        page = browser.new_page(viewport={"width": width, "height": 880}, service_workers="block")
        page.set_default_timeout(7000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.route("**/*", ui["intercept"])
        page.add_init_script("window.role='teacher';window.reads=[];localStorage.setItem('mathquiz.tour.v1.tester','1')")
        page.goto(ui["base"]+"profile.html")
        page.locator("#logout").wait_for()
        page.evaluate("window.aliveMarker='same-document';window.header=document.querySelector('#site-header')")
        page.locator('main a[href="ai.html"]').click()
        if width < 1000:
            page.locator("#app [data-act=sidebar]").first.click()
        page.get_by_text("Saved chat",exact=True).wait_for()
        page.locator(".history-open").first.click()
        page.get_by_text("A saved answer.",exact=True).wait_for()
        assert page.locator(".studio-actions h1").inner_text()=="Saved chat"
        assert page.locator("#studio-history #ai-tab-history").count()==1
        assert page.locator(".studio-actions #ai-related-toggle").is_visible()
        assert page.locator("#ai-related-panel").is_hidden()
        assert page.evaluate("""[...document.querySelectorAll('#app .ico use')].every(u=>document.querySelector(u.getAttribute('href')))""")
        page.evaluate("document.documentElement.style.setProperty('--text-scale','1.25')")
        for selector in ["#ai-prompt", ".msg-body"]:
            assert page.locator(selector).first.evaluate("el=>getComputedStyle(el).fontSize")=="20px"
        page.evaluate("document.documentElement.style.removeProperty('--text-scale')")
        if width>1100:
            page.locator("#ai-related-toggle").click()
            for panel, initial, step in [("#studio-history",304,50),("#ai-related-panel",288,-50)]:
                grip=page.locator(panel+" .panel-grip")
                rect=grip.bounding_box()
                page.mouse.move(rect["x"]+5,rect["y"]+120)
                page.mouse.down()
                page.mouse.move(rect["x"]+5+step,rect["y"]+120)
                page.mouse.up()
                assert page.locator(panel).bounding_box()["width"]==initial+50
                toggle=page.locator("#app [data-act=sidebar]")
                toggle.click()
                assert page.locator("#studio-history").is_hidden()
                assert toggle.get_attribute("aria-expanded")=="false"
                assert page.locator("#ai-related-panel").is_visible()
                toggle.click()
                assert page.locator(panel).bounding_box()["width"]==initial+50
                grip.press("Enter")
                assert page.locator(panel).bounding_box()["width"]==initial
            page.locator("#ai-related-close").click()
        page.locator("#ai-prompt").fill("Unsent text")
        page.evaluate("window.studioForm=document.querySelector('#ai-chat-form')")
        reads = page.evaluate("reads.filter(x=>x.action==='chat.list'||x.action==='chat.get').length")
        assert page.evaluate("window.authStarts") == 1
        assert page.evaluate("document.documentElement.scrollWidth") <= width
        # Use a visible in-app navigation link; mobile header uses its account link.
        page.locator('#account-link').click()
        page.locator("#logout").wait_for()
        assert not page.locator("#ai-prompt").is_visible()
        assert page.evaluate("window.aliveMarker") == "same-document"
        page.keyboard.press("Control+k")
        assert not page.locator("#ai-command-dialog").is_visible()
        page.locator('main a[href="ai.html"]').click()
        page.locator("#ai-prompt").wait_for()
        assert page.locator("#ai-prompt").input_value() == "Unsent text"
        assert page.get_by_text("A saved answer.",exact=True).is_visible()
        assert page.evaluate("window.studioForm===document.querySelector('#ai-chat-form')&&window.header===document.querySelector('#site-header')")
        assert page.evaluate("window.authStarts") == 1
        assert page.evaluate("reads.filter(x=>x.action==='chat.list'||x.action==='chat.get').length") == reads
        page.go_back()
        page.locator("#logout").wait_for()
        page.go_forward()
        page.locator("#ai-prompt").wait_for()
        assert page.locator("#ai-prompt").input_value() == "Unsent text"
        assert page.evaluate("window.authStarts") == 1
        page.locator('#account-link').click()
        page.locator('main a[href="ai.html?mode=job"]').click()
        page.locator("#ai-jobs-panel").wait_for()
        if width<=760: page.locator("#app [data-act=sidebar]").first.click()
        page.locator("#ai-tab-chat").click()
        assert page.locator("#ai-prompt").input_value() == "Unsent text"
        assert page.evaluate("window.authStarts") == 1
        assert not errors, errors
        # A direct Studio bookmark also enters through the same app shell.
        page.goto(ui["base"]+"ai.html?thread="+thread)
        page.get_by_text("A saved answer.",exact=True).wait_for()
        page.evaluate("window.direct='same-document'")
        page.locator('#account-link').click()
        page.locator("#logout").wait_for()
        assert page.evaluate("window.direct==='same-document' && window.authStarts===1")
        page.close()
        print("PASS",width,"shared session, retained draft and history, browser back/forward")
    for role in ("student","guest"):
        page = browser.new_page()
        page.route("**/*", ui["intercept"])
        page.add_init_script(f"window.role='{role}';window.reads=[]")
        page.goto(ui["base"]+"ai.html")
        if role=="student":
            page.get_by_text("Access restricted",exact=True).wait_for()
        else:
            page.wait_for_url("**/login.html**")
        assert page.locator("#studio-host").count()==0
        assert not page.evaluate("reads.some(x=>x.action==='chat.list'||x.action==='chat.get')")
        page.close()
        print("PASS",role,"no Studio mount or private reads")
    browser.close()
