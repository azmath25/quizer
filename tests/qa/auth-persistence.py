"""Offline Firebase Auth SDK persistence test with stubbed identity endpoints.
Set FIREBASE_SDK_DIR to a local mirror of the configured Firebase ESM files.
No production configuration, credentials or network requests are used.
"""
import base64
import json
import os
import re
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
SDK = Path(os.environ["FIREBASE_SDK_DIR"])
CLIENT = (ROOT / "js/firebase-client.js").read_text()
VERSION = re.search(r'FIREBASE_SDK_VERSION = "([^"]+)"', CLIENT)[1]
ORIGIN = "http://127.0.0.1:4173"
EMAIL = "fixture@example.invalid"
calls = []
blocked = []

def encode(data):
    return base64.urlsafe_b64encode(json.dumps(data).encode()).decode().rstrip("=")

def intercept(route):
    req = route.request
    url = urlsplit(req.url)
    def script(body):
        route.fulfill(body=body,content_type="application/javascript",
                      headers={"Access-Control-Allow-Origin":"*"})
    if req.url == ORIGIN+"/":
        return route.fulfill(body="<title>Local test</title>",content_type="text/html")
    if req.url == ORIGIN+"/js/firebase-client.js":
        return script(CLIENT)
    if req.url == ORIGIN+"/js/firebase-config.js":
        return script('export const firebaseConfig={projectId:"demo-test",apiKey:"demo-test",appId:"demo-test"}')
    if req.url == ORIGIN+"/js/app-config.js":
        return script('export const appConfig={emulators:{enabled:false},functionsRegion:"europe-west1"}')
    if req.url.startswith(f"https://www.gstatic.com/firebasejs/{VERSION}/"):
        name = Path(url.path).name
        if name in ["firebase-app.js","firebase-auth.js"]:
            return script((SDK/name).read_text())
        if name == "firebase-firestore.js":
            return script('export const getFirestore=()=>({}),doc=()=>({}),onSnapshot=()=>()=>{};')
        if name == "firebase-functions.js":
            return script('''export const getFunctions=()=>({}),httpsCallable=()=>async()=>({data:{data:{
              role:"student",accountStatus:"active",roleVersion:1,capabilities:{teach:false,admin:false},
              profile:{uid:"fixture",displayName:"Demo",email:"fixture@example.invalid",emailVerified:true}
            }}});''')
    if url.hostname in ("identitytoolkit.googleapis.com","securetoken.googleapis.com"):
        headers = {"Access-Control-Allow-Origin":ORIGIN,"Access-Control-Allow-Methods":"POST, OPTIONS",
                   "Access-Control-Allow-Headers":req.headers.get("access-control-request-headers","*")}
        if req.method == "OPTIONS":
            return route.fulfill(status=204,headers=headers)
        action=url.path.split(":")[-1].split("/")[-1]
        calls.append(action)
        token=encode({"alg":"none"})+"."+encode({"sub":"fixture","iat":100,"exp":3700,"auth_time":100})+".fixture"
        if action=="signInWithPassword":
            data=dict(localId="fixture",email=EMAIL,idToken=token,refreshToken="local-only",expiresIn="3600")
        elif action=="lookup":
            data=dict(users=[dict(localId="fixture",email=EMAIL,emailVerified=True,displayName="Demo")])
        elif action=="token":
            data=dict(id_token=token,refresh_token="local-only",expires_in="3600")
        else:
            return route.abort()
        return route.fulfill(json=data,headers=headers)
    blocked.append(url.hostname)
    route.abort()

def visit(context, days):
    page=context.new_page()
    page.add_init_script(f"const now=Date.now;Date.now=()=>now()+{days}*86400000;")
    page.goto(ORIGIN)
    return page, page.evaluate("""async()=>{
      window.client=await import('/js/firebase-client.js');
      await client.initFirebase();
      return client.getSession();
    }""")

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_EXECUTABLE"))
    context=browser.new_context(service_workers="block")
    context.route("**/*",intercept)
    page,session=visit(context,0)
    assert session["status"]=="ready" and session["user"] is None,session
    page.evaluate("async email=>{await client.loginWithEmail(email,'synthetic-only')}",EMAIL)
    page.wait_for_function("client.getSession().roleResolved && client.getSession().user?.uid==='fixture'")
    page.close()
    page,session=visit(context,31)
    assert session["status"]=="ready" and session["user"]["uid"]=="fixture",session
    assert calls.count("signInWithPassword")==1 and "token" in calls,calls
    page.evaluate("async()=>{const c=await client.getFirebaseServices();await c.authSDK.signOut(c.auth)}")
    page.close()
    page,session=visit(context,32)
    assert session["status"]=="ready" and session["user"] is None,session
    assert not blocked,blocked
    print("PASS restored at simulated day 31 with token refresh, signed out on day 32",calls)
    browser.close()
