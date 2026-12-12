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
    const old = knownLinks.get(img.getAttribute("src"));
    if (!old || old.epoch !== getSession().epoch) return;
    img.dataset.linkRetries = String(Number(img.dataset.linkRetries || 0) + 1);
    try {
      const result = await api("getAssetLinks", {
        context: old.context,
        assetIds: [old.assetId],
      });
      const link = result.links[0];
      if (!link || old.epoch !== getSession().epoch || !img.isConnected) return;
      knownLinks.set(link.url, old);
      cache.set(JSON.stringify(old.context) + old.assetId, {
        url: link.url,
        expires: Date.parse(link.expiresAt),
      });
      img.src = link.url;
    } catch {
      img.alt = "Image unavailable. Reload to check access.";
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
export async function resolveImages(bindings = {}, context) {
  const ids = [...new Set(Object.values(bindings))];
  if (!ids.length) return {};
  const scope = JSON.stringify(context),
    needed = ids.filter(
      (id) =>
        !cache.has(scope + id) ||
        cache.get(scope + id).expires < Date.now() + 15000,
    );
  await Promise.all(
    Array.from({ length: Math.ceil(needed.length / 20) }, (_, n) => {
      const batch = needed.slice(n * 20, n * 20 + 20),
        key = scope + batch.join(",");
      if (!inflight.has(key))
        inflight.set(
          key,
          api("getAssetLinks", { context, assetIds: batch })
            .then((result) => {
              for (const link of result.links) {
                knownLinks.set(link.url, {
                  assetId: link.assetId,
                  context,
                  epoch: getSession().epoch,
                });
                cache.set(scope + link.assetId, {
                  url: link.url,
                  expires: Date.parse(link.expiresAt),
                });
                // Warm the browser cache so the image is ready when shown.
                const warm = new Image();
                warm.src = link.url;
              }
            })
            .finally(() => inflight.delete(key)),
        );
      return inflight.get(key);
    }),
  );
  return Object.fromEntries(
    Object.entries(bindings).map(([alias, id]) => [
      alias,
      cache.get(scope + id)?.url,
    ]),
  );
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
