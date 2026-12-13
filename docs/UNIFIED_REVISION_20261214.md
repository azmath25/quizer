# Quizer revision checkpoint · 14 December 2026

Branch `revision/unified-quizer-20261214` started from `ai` at ee9a2e0. No merge or production rollout. The remaining acceptance work is listed below.

## Verified locally

- Q1–Q2. One static build, compatibility redirects and an authorized draft snapshot for up to 100 questions. Larger drafts can use the existing paged editor. The build and 19 static routes passed.
- Q3–Q4. Server-selected modes share the existing pinned Mimo chat workflow v1. The tests cover request conflicts, editing, cancellation, switching conversations, role checks and released student results. Standalone diagram generation stays disabled. Chat uses extracted image or PDF page content.
- Q5. A saved extraction fixture passed through emulated Auth, Firestore, Storage and the background import worker. Replaying the steps produced one private editable quiz. Ambiguous split questions go to review. The test used the local Firestore import adapter.
- Q6. Saved draft PDF export sends the quiz ID and version. Preview and printing are optional. Admin AI access changes are versioned and audited. Daily chat counts show requests, not billed cost.
- 748 root tests, 99 Functions tests, 99 emulator integration and rules tests, and one transport test passed. Run npm test, npm --prefix functions test, npm run test:integration and npm run test:transport. The local emulator runs used a proxy-free loopback environment.
- After npm run build, run python tests/qa/unified-studio.py with Playwright Chromium. It passed at 320, 390 and 1280 pixels with mocked Firebase and PDF responses.

## Local benchmark

Run the Firestore emulator with project demo-mathquiz-v2 and execute node scripts/benchmark-draft-snapshot.mjs. Each row covers all preview questions in 20 warm samples. The original preview requests five items per page. Firestore was local and the revision provider was in memory. Bytes measure serialized response data. All samples succeeded.

| Questions | Read path | Requests | Median ms | p95 ms | Bytes |
|---|---|---:|---:|---:|---:|
| 1 | Paged | 2 | 38.9 | 66.6 | 429 |
| 1 | Snapshot | 1 | 18.9 | 40.4 | 432 |
| 100 | Paged | 21 | 304.7 | 718.5 | 27604 |
| 100 | Snapshot | 1 | 25.7 | 44.2 | 27398 |

## Next session

1. Q0 and Q7 remain open. Confirm deployed versions, backup and rollback readiness. Firebase CLI had no authenticated account. Compare the candidate against current main before merging.
2. Check the existing 20261213 chat management migration, then apply db/migrations/20261214_chat_capabilities.sql in the target environment. Deploy and verify Firestore indexes before Functions. Confirm the existing QUIZER_PROD1_ENABLED setting, scheduler, compiler identity and secrets. Release the single frontend last.
3. Test authenticated accounts, cross-device chat history, actual model replies, image and PDF quality, Neon-backed imports, real PDF downloads, released results and recovery. Verify the USD 1 document limit including retries against Mimo billing. Chat and memory ceilings are USD 0.05 and 0.003 per run. Single-page extraction defaults to USD 0.15.
4. Measure cold and warm production latency including authentication, network, rendering and inference. Complete the 12 acceptance checks before claiming release readiness. Leave the separate Mimo redesign for later.
