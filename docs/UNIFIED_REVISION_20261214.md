# Quizer revision checkpoint · 14 December 2026

The candidate on `revision/unified-quizer-20261214` incorporates AI ee9a2e0 and main 02e1d56. The integration commit is a982e36. Both are ancestors and the merge-tree check against main returns the exact candidate tree. The production branches and deployments remain unchanged.

## December 14 handoff

- Live GitHub Pages release.txt reported Core 02e1d56 and AI ee9a2e0. The public listPublicQuizzes endpoint returned HTTP 200 on six consecutive reads of one record. The first took 7.714 s. The next five reused the connection with median 725 ms and maximum 876 ms. Each response was 876 bytes. These are proxy measurements of the existing catalog endpoint. They do not establish a cold start or candidate quiz latency.
- The connected browser suite used the Firebase web SDK, local Auth, Firestore and Storage emulators, the callable handler on loopback and a local worker. Teacher, student and admin login passed. Student draft denial and sign-out passed. Repeated session reads skipped redundant profile writes. Revoking and restoring AI access preserved unsaved teacher edits. Unchanged save sent no request and a title change sent one patch.
- Use in quiz selects up to 12 messages from the latest 50 in the current conversation. Send creates a draft or accepts edit instructions. Revise quiz selects the previous generated result for a new version. The server resolves references from the owner’s thread and excludes unrelated history. Oversize selections are refused before submission. The workflow keeps the existing input and spending limits. Model responses in these tests were simulated.
- Import preview supports missing and existing images, preserving the original TeX alias. Replacing a file in an import affects all uses of that alias. Saved draft preview stages a new image for one quiz slot. Undo is available before saving. Save creates a private problem copy and updates the slot, preserving the original problem and published revision. The emulator test verified the new asset ID, statement, accepted answers and reload. Replacements must be saved before leaving the editor.
- A local XeLaTeX and Poppler test checked all 35 question numbers, Azerbaijani capital Ə and an embedded PNG across multiple pages. The generator uses Unicode font fallbacks, reports missing glyphs and separates questions. Verify the deployed compiler font inventory and output.
- The live registry contains teacher chat v1 and PDF v3. One inspected PDF job had four completed pages and a TikZ timeout with unknown provider outcome. No job was replayed. New checks block uncertain charges across single upload, individual page and whole document retry. Failed-page details use allowlisted codes. Completed pages remain reviewable. Terminal failures stop routine polling. Tests reject incomplete page lists, repeated numbers, mismatched workflow versions and unexpected spending settings before import.
- Production has the existing chat-management index and application role grants. Both new message fields are absent. The development branch lacks the production application role, so its grant could not be rehearsed. The structural changes were run twice in one transaction, the field count changed from 0 to 2, and rollback restored 0. No production schema, billing policy or data was changed.
- No production release, backup creation, paid provider request or GitHub Actions run was performed. No manual Neon snapshot was listed. The observed history window was one hour. Verify recovery before rollout.


## Verified locally

- Q1–Q2. One static build, compatibility redirects and an authorized draft snapshot for up to 100 questions. Larger drafts can use the existing paged editor. The build and 19 static routes passed.
- Q3–Q4. Server-selected modes share the existing pinned Mimo chat workflow v1. The tests cover request conflicts, editing, cancellation, switching conversations, role checks and released student results. Standalone diagram generation stays disabled. Chat uses extracted image or PDF page content.
- Q5. A saved extraction fixture passed through emulated Auth, Firestore, Storage and the background import worker. Replaying the steps produced one private editable quiz. Ambiguous split questions go to review. The test used the local Firestore import adapter.
- Q6. Saved draft PDF export sends the quiz ID and version. Preview and printing are optional. Admin AI access changes are versioned and audited. Daily chat counts show requests, not billed cost.
- Across the local runs, 750 root tests, 104 Functions tests, 100 emulator integration and rules tests, and one transport test passed (955 total). Run npm test, npm --prefix functions test, npm run test:integration and npm run test:transport. The local emulator runs used a proxy-free loopback environment.
- After npm run build, run python tests/qa/unified-studio.py with Playwright Chromium. It passed at 320, 390 and 1280 pixels with mocked Firebase and PDF responses.

- Run npm run test:connected with Firebase emulators, Python Playwright and Chromium. Run node tests/qa/compiled-quiz.mjs with XeLaTeX and Poppler. The Studio browser suite passed at 320, 390 and 1280 px including source selection, revision and partial document review.

## Local benchmark

Run the Firestore emulator with project demo-mathquiz-v2 and execute node scripts/benchmark-draft-snapshot.mjs. Each row covers all preview questions in 20 warm samples. The original preview requests five items per page. Firestore was local and the revision provider was in memory. Bytes measure serialized response data. All samples succeeded.

| Questions | Read path | Requests | Median ms | p95 ms | Bytes |
|---|---|---:|---:|---:|---:|
| 1 | Paged | 2 | 38.9 | 66.6 | 429 |
| 1 | Snapshot | 1 | 18.9 | 40.4 | 432 |
| 100 | Paged | 21 | 304.7 | 718.5 | 27604 |
| 100 | Snapshot | 1 | 25.7 | 44.2 | 27398 |

## Next session

1. Q0 and Q7 remain open. Confirm deployed versions, backup and rollback readiness. Firebase CLI had no authenticated account. Recheck both branch heads if they change after this report. Older release scripts reference prior branches and can modify Mimo. Do not use them for this candidate.
2. Check the existing 20261213 chat management migration, then apply db/migrations/20261214_chat_capabilities.sql in the target environment. Deploy and verify Firestore indexes before Functions. Confirm the existing QUIZER_PROD1_ENABLED setting, scheduler, compiler identity and secrets. Release the single frontend last.
3. Test authenticated accounts, cross-device chat history, actual model replies, image and PDF quality, Neon-backed imports, real PDF downloads, released results and recovery. Verify the USD 1 document limit including retries against Mimo billing. Chat and memory ceilings are USD 0.05 and 0.003 per run. Single-page extraction defaults to USD 0.15.
4. Measure cold and warm production latency including authentication, network, rendering and inference. Complete the 12 acceptance checks before claiming release readiness. Leave the separate Mimo redesign for later.

## Status against the 12 acceptance criteria

The revision is on the GitHub branch. Production acceptance remains open. This report groups the 195 proposed processes by outcome. It does not certify each process individually.

| Area | Implemented or verified locally | Remaining work |
|---|---|---|
| 1. Unified application | Single build and navigation, compatibility links, AI access by role | Test existing links on the release host |
| 2. Accounts, quizzes and problem bank | Role checks, draft reads, change-only saves, import and permission regression tests | Exercise the full teacher, admin and student journeys on connected services |
| 3. Conversations | History, search, rename, pin, archive, restore, delete, export, edit, regenerate, stop, LaTeX diagnostics and Copy TeX | Verify cross-device history, edits and cancellation with real accounts |
| 4. Workflow bindings | Ten teacher modes use a shared versioned workflow. Student explanations use released results only | Check live bindings, model quality and cost. Standalone diagram generation is disabled |
| 5. Attachments | Text, TeX, images and selected PDF pages. Chat uses extracted content | Test real files, visual accuracy and error recovery. Direct visual conversation and generated image output are incomplete |
| 6. Automatic private quiz | Replayed worker steps produced one editable quiz from extracted data | Run a real PDF through Mimo and Neon. Check figures, split questions, retry billing and the USD 1 limit |
| 7. PDF downloads | Revision-based assembly, download controls and optional print preview | Verify the deployed compiler output, including diagrams and fonts |
| 8. Performance | Local preview benchmarks for 1 and 100 questions | Measure all cold and warm targets on the deployed application |
| 9. Background jobs | Durable receipts, retry checks, chat switching and import replay | Check real scheduler recovery after disconnection, timeouts and reloads |
| 10. Desktop and mobile | Selected Studio flows in Chromium at three widths | Verify remaining screens on physical devices and Safari |
| 11. Data and permissions | Emulator checks for ownership, access revocation and released answers | Confirm backups, restore readiness and data consistency across the actual migration |
| 12. Production release | Migration, indexes and single-build release workflow prepared | Apply approved changes, deploy, confirm serving revisions and run acceptance checks |

Other open work includes AI spending and performance dashboards, independent visual and mathematical quality checks, and the later Mimo redesign. The admin view currently reports daily chat request counts.

## M2 · Typed teacher chat integration

The ten teacher conversation modes can now submit a one-group job to Mimo v2.
The server constructs the graph with the existing published teacher workflow and
its reply export. A job permits one child run with a hard USD 0.05 run policy.
The browser cannot supply workflow IDs, the graph, or a budget. Quizer saves the
validated reply in the original conversation and processes quiz drafts and LaTeX
diagnostics as before. No automatic fallback submits a second paid request.

The server flag QUIZER_MIMO_TYPED_CHAT defaults to off. Enable it on the AI hub
only after deploying Mimo migration 0028, enabling typed flows on the worker and
execution API, and checking queue recovery and project access. The scheduler and
AI hub must both run the updated job reader. The transport travels with the job.
Stopping new v2 submissions requires turning off the flag. Keep Mimo running
until accepted jobs finish. Student explanations, memory, direct synchronous
calls and the document pipeline keep their existing routes.

Run from the Quizer root with Mimo's Python dependencies installed.

```sh
npm test
npm --prefix functions test
node tests/qa/mimo-typed-bridge.mjs ../mimo/backend
```

The last check passes a Quizer request through a local Mimo worker backed by an
in-memory SQL database, then reads its committed reply through the Quizer client.
It uses an echo workflow. Real teacher responses, latency, billing and production
queue recovery remain to be verified. The adapter adds one revision read for
a completed job. A dedicated workflow for each capability is not included.

## Auto routing and draft repair

Select Auto in AI Studio. A teacher can name a quiz, request a title change,
replace an exact phrase in one question or attach a PNG/JPEG to a numbered
question. The router uses an additional model request with a USD 0.003 run cap.
Only a validated plan can select an existing capability. The caller's normal
permissions apply to all operations. No raw database queries or arbitrary
workflow IDs are accepted from the planner. The draft link lasts for the open
conversation view. Switching conversations or reloading clears it.

Draft edits require confirmation. A question edit creates a private problem
copy, then updates one slot using the draft version. If the version changes
between these two operations, an unattached private copy can remain. Answers
are preserved and must be checked after wording changes. For multiple diagrams,
use the editor's preview to pick the exact image.

Automatic private import can keep a complete question with a single missing
diagram. The extracted source is retained. The draft has a visible placeholder
that blocks publication. Edit in chat shows the source page and draft position.
These warnings describe the original import. A whole failed page, mixed results
for multiple diagrams, and ambiguous cross-page questions still need review.

Local verification covers the route schema, isolated edits, failed diagram
conversion and the Studio chooser at 320, 390 and 1280 px using mocked services.
Live model routing quality, actual costs and cloud publication remain unverified.
