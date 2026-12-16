"""Exercise the real editor, import preview, save diff and quiz controls offline."""
import os
import runpy
from pathlib import Path
from playwright.sync_api import sync_playwright

qa = Path(__file__).parent
ui = runpy.run_path(str(qa / 'interface.py'))
fixture = """
const itemOrder=location.search.includes('partial')
 ?Array.from({length:22},(_,i)=>'slot'+(i+1)).slice(sessionStorage.committed?20:0)
 :['slot1','slot2','slot3']
if(location.search.includes('partial')&&x.action==='saveQuizDraft'){
 if(!sessionStorage.committed)sessionStorage.committed='1'
 else if(!sessionStorage.failed){sessionStorage.failed='1';throw Error('Simulated outage')}
}
const fields={title:'Practice',description:'',difficulty:'',subject:'Algebra',settings:{
  durationSeconds:1800,allowBack:true,shuffleQuestions:false,shuffleOptions:false,penalty:0,
  passFailEnabled:false,passPercentage:50,scoreRelease:'immediate',solutionRelease:'never'}}
if(sessionStorage.newer)fields.description='New remote description'
const items=itemOrder.map((itemId,i)=>({itemId,problemRevisionId:'rev'+itemId,problemId:'problem'+itemId,points:2}))
const questions=items.map((x,i)=>({...x,content:{type:'open',answerMode:'auto',statementLatex:'Find $x='+i+'$.',questionAssetBindings:{}},grading:{acceptedAnswers:[''+i],solutionAssetBindings:{}}}))
if(x.action==='getQuizDraft')data={quiz:{title:'Practice',version:1},draft:{...fields,itemOrder,version:sessionStorage.committed||sessionStorage.newer?2:1},items,questions}
if(x.action==='getQuizDraftItems')data={items:x.itemIds.map(id=>questions.find(row=>row.itemId===id))}
if(x.action==='saveQuizDraft')data={version:x.expectedDraftVersion+1,draftVersion:x.expectedDraftVersion+1,itemOrder:x.itemOrder||itemOrder}
if(x.action==='startAttempt')data={attemptId:'try',quizId:'a',quizRevisionId:'r1',quizTitle:'Demo',status:'active',ordinal:1,
  currentFrontier:0,settings:{allowBack:true},order:['q1','q2'],uiState:{currentIndex:0,flaggedItemIds:[]},answeredCount:0,answeredItemIds:[],answerVersion:0}
if(x.action==='getAttemptQuestions')data={items:x.itemIds.map(id=>({itemId:id,type:'choice',points:2,statementLatex:'Pick $2+2$',
 options:[{id:'one',textLatex:'$4$'},{id:'two',textLatex:'$5$'}],answer:{value:'',revision:0}}))}
if(x.action==='saveAnswers')data={answerVersion:1,answeredCount:1,answeredItemIds:['q1'],confirmed:x.changes.map(c=>({itemId:c.itemId,revision:1})),savedAt:new Date().toISOString()}
"""
ui['intercept'].__globals__['stub'] = ui['stub'].replace('let data={items:[]};','let data={items:[]};'+fixture)
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_EXECUTABLE'))
    for width in [390,1280]:
        page=browser.new_page(viewport={'width':width,'height':860},service_workers='block')
        page.set_default_timeout(11000)
        page.route('**/*',ui['intercept'])
        errors=[]
        page.on('pageerror',lambda exc: errors.append(str(exc)))
        page.add_init_script("window.role='teacher';window.reads=[];localStorage.setItem('mathquiz.tour.v1.tester','1')")
        page.goto(ui['base']+'upload.html?id=draft')
        page.locator('#quiz-form').wait_for()
        if width<900:
            page.click('#quiz-preview-tab')
        page.locator('.preview-question mjx-container').first.wait_for()
        assert page.locator('.preview-question').count()==3
        before = page.inner_text('#save-state')
        page.select_option('#preview-jump',index=2)
        page.wait_for_function("document.activeElement.dataset.position==='2'")
        assert page.inner_text('#save-state') == before
        if width<900:
            page.click('#quiz-edit-tab')
        page.click('[data-down="slot1"]')
        assert page.locator('[data-slot]').first.get_attribute('data-slot')=='slot2'
        page.click('[data-remove="slot3"]')
        assert page.locator('[data-slot]').count()==2
        page.fill('[name=title]','Updated title')
        page.click('#quiz-form button[type="submit"]')
        page.wait_for_function("document.querySelector('#save-state').textContent.includes('Draft saved')")
        saves=page.evaluate("reads.filter(x=>x.action==='saveQuizDraft')")
        assert saves[0]['removeItemIds']==['slot3'] and saves[-1]['itemOrder']==['slot2','slot1'],saves
        assert saves[-1]['patch']=={'title':'Updated title'},saves
        assert len([s for s in page.evaluate('reads') if s['action']=='getQuizDraft'])==1
        page.goto(ui['base']+'upload.html')
        page.click('#load-example')
        page.wait_for_function("document.querySelectorAll('#import-preview .preview-question').length>0")
        assert not page.locator('#import-save').is_disabled()
        page.goto(ui['base']+'quiz.html?id=a')
        page.click('#start')
        page.click('#rules-begin')
        page.locator('#flag').wait_for()
        assert page.locator('.quiz-rules').count()==0
        flag=page.locator('#flag')
        size=flag.bounding_box()['width']
        flag.click()
        assert flag.get_attribute('aria-pressed')=='true' and size==flag.bounding_box()['width']
        page.check('input[name=answer][value=one]')
        page.locator('#question-grid .answered').wait_for(state='attached')
        page.click('#clear-answer')
        assert page.locator('#question-grid .answered').count()==0
        page.click('#next')
        page.wait_for_function("document.querySelector('.question-meta strong').textContent.includes('2 OF 2')")
        assert page.locator('input[name=answer]:checked').count()==0
        assert not errors,errors
        print('PASS',width,'draft save, removal, preview, start, flag, clear, next')
        page.close()
    page=browser.new_page(viewport={'width':1280,'height':900},service_workers='block')
    page.set_default_timeout(12000)
    page.route('**/*',ui['intercept'])
    page.add_init_script("window.role='teacher';window.reads=[];localStorage.setItem('mathquiz.tour.v1.tester','1')")
    submit='#quiz-form button[type=submit]'
    page.goto(ui['base']+'upload.html?id=partial')
    for j in range(1,22):
        page.click('[data-remove=slot'+str(j)+']')
    page.click(submit)
    page.wait_for_function("document.querySelector('#save-state').textContent.includes('Save incomplete')")
    page.reload()
    page.click('[data-restore]')
    page.click(submit)
    page.wait_for_function("document.querySelector('#save-state').textContent.includes('Draft saved')")
    writes=page.evaluate("reads.filter(x=>x.action==='saveQuizDraft')")
    assert len(writes)==1 and writes[0]['removeItemIds']==['slot21'] and writes[0]['expectedDraftVersion']==2,writes
    page.evaluate('sessionStorage.removeItem("committed")')
    page.goto(ui['base']+'upload.html?id=remote')
    page.fill('[name=title]','My local title')
    page.wait_for_function("document.querySelector('#save-state').textContent.includes('kept on this device')")
    page.evaluate("sessionStorage.newer='1'")
    page.reload()
    page.click('[data-restore]')
    assert page.input_value('textarea[name=description]')=='New remote description'
    page.click(submit)
    page.wait_for_function("document.querySelector('#save-state').textContent.includes('Draft saved')")
    writes=page.evaluate("reads.filter(x=>x.action==='saveQuizDraft')")
    assert writes[0]['patch']=={'title':'My local title'},writes
    print('PASS interrupted 21 deletions and newer metadata on restore')
    browser.close()
