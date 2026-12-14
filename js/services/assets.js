import { getFirebaseServices, getSession } from "../firebase-client.js";
import { api, waitForJob } from "./api.js";
const cache = new Map();
const knownLinks = new Map();
const inflight = new Map();
const blobs = new Map();
document.addEventListener("session-cleared", () => {
  cache.clear();
  knownLinks.clear();
  inflight.clear();
  for (const p of blobs.values())
    p.then(
      (u) => u.startsWith("blob:") && URL.revokeObjectURL(u),
      () => {},
    );
  blobs.clear();
});
// Reauthorize an expired image link when an image is loaded later (including an enlarged image).
document.addEventListener(
  "error",
  async (event) => {
    const img = event.target;
    if (
      !(img instanceof HTMLImageElement) ||
      Number(img.dataset.linkRetries || 0) >= 2
    )
      return;
    const failedUrl=img.getAttribute("src");
    const old = knownLinks.get(failedUrl);
    if (!old || old.epoch !== getSession().epoch) return;
    img.dataset.linkRetries = String(Number(img.dataset.linkRetries || 0) + 1);
    try {
      const result = await api("getAssetLinks", {
        context: old.context,
        assetIds: [old.assetId],
      });
      const link = result.links[0];
      if (!link || old.epoch !== getSession().epoch || !img.isConnected || img.getAttribute("src")!==failedUrl) return;
      knownLinks.set(link.url, old);
      cache.set(JSON.stringify([old.epoch, old.context, old.assetId]), {
        url: link.url,
        expires: Date.parse(link.expiresAt),
      });
      img.src = link.url;
    } catch {
      if(img.getAttribute("src")===failedUrl)img.title = "Image unavailable. Reload to check access.";
    }
  },
  true,
);
let uploaded = new WeakMap();
document.addEventListener("session-cleared", () => { uploaded = new WeakMap(); });
export function uploadAsset(file, onProgress = () => {}, kind = "image") {
  // Only reuse the exact same File object in this account/session. Different
  // bytes can have identical names, timestamps, sizes and media types.
  const key = getSession().epoch + "|" + kind;
  let entries = uploaded.get(file);
  if (!entries) { entries = new Map(); uploaded.set(file, entries); }
  if (!entries.has(key)) entries.set(key, sendAsset(file, onProgress, kind).catch(error => {
    entries.delete(key); throw error;
  }));
  return entries.get(key);
}

async function sendAsset(file, onProgress, kind) {
  const epoch = getSession().epoch,
    mime =
      kind === "source"
        ? file.name.endsWith(".json")
          ? "application/json"
          : "text/plain"
        : file.type;
  const reservation = await api("createAssetUpload", {
    kind,
    name: file.name,
    contentType: mime,
    expectedBytes: file.size,
  });
  const c = await getFirebaseServices({storage:true});
  const task = c.storageSDK.uploadBytesResumable(
    c.storageSDK.ref(c.storage, reservation.stagingPath),
    file,
    { contentType: mime },
  );
  await new Promise((resolve, reject) =>
    task.on(
      "state_changed",
      (snapshot) =>
        onProgress({
          stage: "Uploading",
          percent: Math.round(
            (snapshot.bytesTransferred / snapshot.totalBytes) * 100,
          ),
        }),
      reject,
      resolve,
    ),
  );
  if (epoch !== getSession().epoch)
    throw new Error("Your account changed during the upload.");
  const finalized = await api("finalizeAssetUpload", {
    assetId: reservation.assetId,
  });
  if (finalized.jobId)
    await waitForJob(finalized.jobId, (j) =>
      onProgress({ stage: j.progress.stage, percent: 100 }),
    );
  return reservation.assetId;
}
// Coalesce by authorized scope AND individual asset, not the exact batch.
// Current and lookahead questions often request overlapping sets of diagrams.
export async function resolveImages(bindings = {}, context) {
  const ids = [...new Set(Object.values(bindings))];
  if (!ids.length) return {};
  const epoch = getSession().epoch;
  const key = id => JSON.stringify([epoch, context, id]);
  const waits = new Set();
  const missing = [];
  for (const id of ids) {
    const k = key(id), entry = cache.get(k);
    if (entry && entry.expires >= Date.now() + 15000) continue;
    if (inflight.has(k)) waits.add(inflight.get(k));
    else missing.push(id);
  }
  // Reserve all keys synchronously before any other caller can request them.
  for (let i = 0; i < missing.length; i += 20) {
    const batch = missing.slice(i, i + 20);
    const requested = new Set(batch);
    const task = Promise.resolve().then(async () => {
      if (getSession().epoch !== epoch) throw new Error("Your account changed.");
      const result = await api("getAssetLinks", {context, assetIds:batch});
      if (getSession().epoch !== epoch) throw new Error("Your account changed.");
      const links = new Map();
      for (const link of result.links || []) {
        if (!requested.has(link.assetId) || !link.url ||
          !Number.isFinite(Date.parse(link.expiresAt))) continue;
        links.set(link.assetId, link);
      }
      if (batch.some(id => !links.has(id)))
        throw new Error("An authorized diagram link was not returned.");
      for (const link of links.values()) {
        knownLinks.set(link.url, {assetId:link.assetId,context,epoch});
        cache.set(key(link.assetId), {url:link.url,expires:Date.parse(link.expiresAt)});
      }
    }).finally(() => {
      for (const id of batch)
        if (inflight.get(key(id)) === task) inflight.delete(key(id));
    });
    for (const id of batch) inflight.set(key(id),task);
    waits.add(task);
  }
  await Promise.all(waits);
  if (getSession().epoch !== epoch) throw new Error("Your account changed.");
  return Object.fromEntries(Object.entries(bindings).map(([alias,id]) => [alias,cache.get(key(id))?.url]));
}

const withTimeout = (promise, ms) =>
  Promise.race([
    promise,
    new Promise((_, no) => setTimeout(() => no(new Error("timeout")), ms)),
  ]);
function warm(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = img.onerror = resolve;
    img.src = url;
  });
}
async function download(url) {
  try {
    const response = await withTimeout(
      fetch(url, { referrerPolicy: "no-referrer" }),
      20000,
    );
    if (!response.ok) throw new Error("status");
    return URL.createObjectURL(await response.blob());
  } catch {
    // Without bucket CORS the bytes cannot be read; fall back to the signed URL.
    await withTimeout(warm(url), 20000).catch(() => {});
    return url;
  }
}
// Resolves once every image is actually downloaded, returning stable (non-expiring) local URLs.
export async function loadImages(bindings = {}, context) {
  const urls = await resolveImages(bindings, context),
    out = {};
  await Promise.all(
    Object.entries(bindings).map(async ([alias, assetId]) => {
      if (!urls[alias]) return;
      if (!blobs.has(assetId)) blobs.set(assetId, download(urls[alias]));
      out[alias] = await blobs.get(assetId);
    }),
  );
  return out;
}
