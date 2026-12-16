import { firebaseConfig } from "./firebase-config.js";
import { appConfig } from "./app-config.js";
export const FIREBASE_SDK_VERSION = "13.1.0";
let state = {
  status: "initializing",
  authResolved: false,
  roleResolved: false,
  user: null,
  profile: null,
  role: "student",
  accountStatus: "active",
  capabilities: { teach: false, admin: false },
  epoch: 0,
  error: "",
};
let services, initialized, unsubscribeRole, storageReady;
let sessionFlight=null;
const listeners = new Set();
export const getSession = () => ({ ...state });
export function watchSession(fn) {
  listeners.add(fn);
  fn(getSession());
  return () => listeners.delete(fn);
}
function update(patch) {
  state = { ...state, ...patch };
  for (const fn of listeners) fn(getSession());
}
const CACHE_KEY = "mathquiz.session.";
const CACHE_TTL = 5 * 60 * 1000;
function readCache(user) {
  try {
    const hit = JSON.parse(sessionStorage.getItem(CACHE_KEY + user.uid));
    const data = hit?.data, age = Date.now() - hit?.at;
    // A profile snapshot never establishes identity. Only reuse one after
    // Firebase has restored the same account, verification state and project.
    if (hit?.project !== firebaseConfig.projectId || !Number.isFinite(age) ||
        age < 0 || age >= CACHE_TTL || data?.profile?.uid !== user.uid ||
        data.profile.email !== user.email || data.profile.emailVerified !== user.emailVerified ||
        !Number.isInteger(data.roleVersion) || data.roleVersion < 1 ||
        data.accountStatus !== "active" || !data.capabilities ||
        !["student","teacher","admin"].includes(data.role)) return null;
    return data;
  } catch {
    return null;
  }
}
function clearPrivate() {
  for (const key of Object.keys(sessionStorage))
    if (key.startsWith("mathquiz.recovery.") || key.startsWith(CACHE_KEY))
      sessionStorage.removeItem(key);
  document.dispatchEvent(new Event("session-cleared"));
}
export function errorMessage(error) {
  const code = error?.code?.replace(/^auth\//, "");
  return (
    {
      "unauthorized-domain":
        "Sign-in is not enabled for this website address. The site owner must add its hostname in Firebase Authentication.",
      "popup-blocked":
        "Your browser blocked the Google sign-in window. Allow pop-ups and try again.",
      "popup-closed-by-user": "Google sign-in was closed.",
      "invalid-credential": "The email or password is incorrect.",
      "email-already-in-use": "This email address already has an account.",
      "weak-password": "Use a stronger password with at least 8 characters.",
      "too-many-requests": "Too many attempts. Please try again later.",
      "network-request-failed":
        "Could not connect. Check your connection and try again.",
      "operation-not-allowed":
        "This sign-in method has not been enabled by the site owner.",
    }[code] ||
    error?.message ||
    "Something went wrong. Please retry."
  );
}
export function refreshSession({force=false}={}) {
  if (!services?.auth.currentUser) return Promise.resolve();
  const uid=services.auth.currentUser.uid, epoch=state.epoch;
  if(!force&&sessionFlight?.uid===uid&&sessionFlight.epoch===epoch)
    return sessionFlight.promise;
  const flight={uid,epoch,promise:null};
  sessionFlight=flight;
  flight.promise=readSession(uid,epoch,flight).finally(()=>{
    if(sessionFlight===flight)sessionFlight=null;
  });
  return flight.promise;
}
async function readSession(uid,epoch,flight){
  const started=performance.now();
  let diagnostic=false,ok=false;try{diagnostic=sessionStorage.getItem('quizer:perf')==='1';}catch{}
  try {
    const reply = await services.functionsSDK.httpsCallable(
      services.functions,
      "api",
    )({ apiVersion: 2, action: "getSessionInfo" });
    ok=true;
    if (sessionFlight!==flight || epoch !== state.epoch || services.auth.currentUser?.uid !== uid) return;
    const data = reply.data.data;
    try {
      sessionStorage.setItem(
        CACHE_KEY + uid,
        JSON.stringify({ project: firebaseConfig.projectId, at: Date.now(), data }),
      );
    } catch {}
    update({
      status: "ready",
      roleResolved: true,
      profile: data.profile,
      role: data.role,
      roleVersion: data.roleVersion ?? 0,
      accountStatus: data.accountStatus,
      capabilities: data.capabilities,
      user: {
        uid,
        email: services.auth.currentUser.email,
        displayName: data.profile.displayName,
        emailVerified: services.auth.currentUser.emailVerified,
      },
      error: "",
    });
  } catch (error) {
    if (sessionFlight===flight && epoch === state.epoch)
      update({
        status: "error",
        roleResolved: false,
        error: errorMessage(error),
      });
  } finally {
    if(diagnostic)console.debug("[Quizer timing] getSessionInfo",{ok,totalMs:Math.round(performance.now()-started)});
  }
}
export function initFirebase() {
  if (initialized) return initialized;
  initialized = (async () => {
    if (!firebaseConfig.projectId && !appConfig.emulators.enabled) {
      update({
        status: "unconfigured",
        error: "The quiz service is not connected yet.",
      });
      return null;
    }
    try {
      if (
        appConfig.emulators.enabled &&
        !String(firebaseConfig.projectId || "demo-mathquiz-v2").startsWith(
          "demo-",
        )
      )
        throw new Error("Emulators require an isolated demo project.");
      const prefix = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/`;
      const [appSDK, authSDK, firestoreSDK, functionsSDK] =
        await Promise.all(
          ["app", "auth", "firestore", "functions"].map(
            (name) => import(prefix + `firebase-${name}.js`),
          ),
        );
      const config = appConfig.emulators.enabled
        ? {
            apiKey: "demo-key",
            authDomain: "demo-mathquiz-v2.firebaseapp.com",
            projectId: "demo-mathquiz-v2",
            appId: "demo-app",
            storageBucket: "demo-mathquiz-v2.appspot.com",
          }
        : firebaseConfig;
      const app = appSDK.getApps().length
          ? appSDK.getApp()
          : appSDK.initializeApp(config),
        auth = authSDK.getAuth(app),
        db = firestoreSDK.getFirestore(app),
        functions = functionsSDK.getFunctions(app, appConfig.functionsRegion);
      services = {
        app,
        auth,
        db,
        functions,
        authSDK,
        firestoreSDK,
        functionsSDK,
      };
      if (appConfig.emulators.enabled) {
        const e = appConfig.emulators;
        authSDK.connectAuthEmulator(auth, `http://${e.host}:${e.auth}`, {
          disableWarnings: true,
        });
        firestoreSDK.connectFirestoreEmulator(db, e.host, e.firestore);
        functionsSDK.connectFunctionsEmulator(functions, e.host, e.functions);
      } else if (appConfig.appCheckSiteKey) {
        const ac = await import(prefix + "firebase-app-check.js");
        ac.initializeAppCheck(app, {
          provider: new ac.ReCaptchaEnterpriseProvider(
            appConfig.appCheckSiteKey,
          ),
          isTokenAutoRefreshEnabled: true,
        });
      }
      await authSDK.setPersistence(auth, authSDK.browserLocalPersistence);
      await new Promise((resolve, reject) => {
        let first = true;
        authSDK.onAuthStateChanged(
          auth,
          async (user) => {
            unsubscribeRole?.();
            unsubscribeRole = null;
            if (state.authResolved && state.user?.uid !== user?.uid)
              clearPrivate();
            update({
              authResolved: true,
              roleResolved: !user,
              user: user
                ? {
                    uid: user.uid,
                    email: user.email,
                    displayName: user.displayName,
                    emailVerified: user.emailVerified,
                  }
                : null,
              profile: null,
              role: "student",
              accountStatus: "active",
              capabilities: { teach: false, admin: false },
              status: user ? "role-loading" : "ready",
              epoch: state.epoch + 1,
              error: "",
            });
            if (user) {
              const cached = readCache(user);
              if (cached)
                update({
                  status: "ready",
                  roleResolved: true,
                  profile: cached.profile,
                  role: cached.role,
                  roleVersion: cached.roleVersion ?? 0,
                  accountStatus: cached.accountStatus,
                  capabilities: cached.capabilities,
                  user: {
                    uid: user.uid,
                    email: user.email,
                    displayName: cached.profile.displayName,
                    emailVerified: user.emailVerified,
                  },
                });
              // The live role listener below still runs on every page. A
              // cache hit must not extend the original five-minute lifetime.
              if (!cached) await refreshSession();
              if (auth.currentUser?.uid === user.uid) {
                unsubscribeRole = firestoreSDK.onSnapshot(
                  firestoreSDK.doc(db, "roles", user.uid),
                  (snap) => {
                    if(auth.currentUser?.uid!==user.uid)return;
                    const role = snap.data();
                    if (!role && snap.metadata?.fromCache) return;
                    // An administrator can revoke AI without changing the teaching role.
                    // Refresh the shared session in place so unsaved quiz edits survive.
                    if(role&&role.role===state.role&&(role.accountStatus??"active")===state.accountStatus&&
                       Number.isInteger(role.version)&&role.version!==(state.roleVersion??0)){
                      void refreshSession({force:true});
                      return;
                    }
                    if (
                      !role ||
                      (role.role !== state.role ||
                        (role.accountStatus ?? "active") !==
                          state.accountStatus)
                    ) {
                      clearPrivate();
                      update({
                        capabilities: { teach: false, admin: false },
                        roleResolved: false,
                        epoch: state.epoch + 1,
                      });
                      refreshSession();
                    }
                  },
                  () => {
                    clearPrivate();
                    update({
                      status: "error",
                      roleResolved: false,
                      capabilities: { teach: false, admin: false },
                      epoch: state.epoch + 1,
                      error:
                        "Your permissions could not be checked. Reload to retry.",
                    });
                  },
                );
              }
            }
            if (first) {
              first = false;
              resolve();
            }
          },
          reject,
        );
      });
      return services;
    } catch (error) {
      update({ status: "error", error: errorMessage(error) });
      return null;
    }
  })();
  return initialized;
}
export async function getFirebaseServices({storage: needsStorage = false} = {}) {
  if (!services) await initFirebase();
  if (!services)
    throw new Error(state.error || "The quiz service is unavailable.");
  if (needsStorage && !services.storage) {
    storageReady ??= (async () => {
      const sdk = await import(`https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-storage.js`);
      const storage = sdk.getStorage(services.app);
      if (appConfig.emulators.enabled) {
        const e = appConfig.emulators;
        sdk.connectStorageEmulator(storage, e.host, e.storage);
      }
      services.storageSDK = sdk;
      services.storage = storage;
    })().catch(error => { storageReady = null; throw error; });
    await storageReady;
  }
  return services;
}
export async function loginWithEmail(email, password) {
  const c = await getFirebaseServices();
  return c.authSDK.signInWithEmailAndPassword(c.auth, email.trim(), password);
}
export async function createAccount(name, email, password) {
  if (password.length < 8)
    throw new Error("Use at least 8 characters for your password.");
  const c = await getFirebaseServices();
  const result = await c.authSDK.createUserWithEmailAndPassword(
    c.auth,
    email.trim(),
    password,
  );
  await c.authSDK.updateProfile(result.user, {
    displayName: name.trim().slice(0, 100),
  });
  await c.authSDK.sendEmailVerification(result.user);
  await refreshSession({force:true});
  if (state.profile && name.trim())
    await c.functionsSDK.httpsCallable(
      c.functions,
      "api",
    )({
      apiVersion: 2,
      action: "updateProfile",
      requestId: crypto.randomUUID(),
      displayName: name.trim().slice(0, 100),
      expectedVersion: state.profile.version,
    });
  return result;
}
export async function loginWithGoogle() {
  const c = await getFirebaseServices(),
    provider = new c.authSDK.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  return c.authSDK.signInWithPopup(c.auth, provider);
}
export async function resetPassword(email) {
  const c = await getFirebaseServices();
  return c.authSDK.sendPasswordResetEmail(c.auth, email.trim());
}
export async function resendVerification() {
  const c = await getFirebaseServices();
  if (c.auth.currentUser)
    await c.authSDK.sendEmailVerification(c.auth.currentUser);
}
export async function reloadAccount() {
  const c = await getFirebaseServices();
  if (!c.auth.currentUser) return;
  await c.authSDK.reload(c.auth.currentUser);
  await c.auth.currentUser.getIdToken(true);
  await refreshSession({force:true});
}
export async function logout() {
  clearPrivate();
  const c = await getFirebaseServices();
  await c.authSDK.signOut(c.auth);
  location.replace("index.html");
}
