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

## Status against the 12 acceptance criteria

The revision is on the GitHub branch. Production acceptance remains open. This report groups the 195 proposed processes by outcome. It does not certify each process individually.

| Area | Implemented or verified locally | Remaining work |
|---|---|---|
| 1. Unified application | Single build and navigation, compatibility links, AI access by role | Compare with current main and test existing links on the release host |
| 2. Accounts, quizzes and problem bank | Role checks, draft reads, change-only saves, import and permission regression tests | Exercise the full teacher, admin and student journeys on connected services |
| 3. Conversations | History, search, rename, pin, archive, restore, delete, export, edit, regenerate, stop, LaTeX diagnostics and Copy TeX | Verify cross-device history, edits and cancellation with real accounts |
| 4. Workflow bindings | Ten teacher modes use a shared versioned workflow. Student explanations use released results only | Check live bindings, model quality and cost. Standalone diagram generation is disabled |
| 5. Attachments | Text, TeX, images and selected PDF pages. Chat uses extracted content | Test real files, visual accuracy and error recovery. Direct visual conversation and generated image output are incomplete |
| 6. Automatic private quiz | Replayed worker steps produced one editable quiz from extracted data | Run a real PDF through Mimo and Neon. Check figures, split questions, retry billing and the USD 1 limit |
| 7. PDF downloads | Revision-based assembly, download controls and optional print preview | Verify real compiler output, including diagrams and fonts |
| 8. Performance | Local preview benchmarks for 1 and 100 questions | Measure all cold and warm targets on the deployed application |
| 9. Background jobs | Durable receipts, retry checks, chat switching and import replay | Check real scheduler recovery after disconnection, timeouts and reloads |
| 10. Desktop and mobile | Selected Studio flows in Chromium at three widths | Verify remaining screens on physical devices and Safari |
| 11. Data and permissions | Emulator checks for ownership, access revocation and released answers | Confirm backups, restore readiness and data consistency across the actual migration |
| 12. Production release | Migration, indexes and single-build release workflow prepared | Apply approved changes, deploy, confirm serving revisions and run acceptance checks |

Other open work includes AI spending and performance dashboards, independent visual and mathematical quality checks, and the later Mimo redesign. The admin view currently reports daily chat request counts.
