# Quizer latency baseline and acceptance

This branch removes repeated trusted revision/draft reads and adds timing diagnostics. No production measurement is claimed. No auth, admission, transaction recheck, cache scope, grading, or exam navigation rule is relaxed.

## Real measurement (before and after deployment)

Use dedicated synthetic quizzes with 1, 20 and 100 questions (text-only and with diagrams), and a test student/teacher. Do not start or modify real student attempts. Enable Verbose logs in browser developer tools and run `sessionStorage.setItem('quizer:perf','1')`, then reload. Record `[Quizer timing]` API durations and `questionRender` fetch/DOM/MathJax breakdown. Disable diagnostics with `sessionStorage.removeItem('quizer:perf')`.

Collect at least 10 warm observations per case; record cold observations separately. Record median and p95, device/network, backend revision, and whether diagrams are cached. Use browser Performance/Network for click-to-first-visible-question and full image paint, which are not equivalent to RPC timing. Test initial start, resume, Next, unchanged save, title-only save, one changed slot, and import intake. Verify no-back attempts do not prefetch unauthorized items and a teacher cannot read another teacher's private draft.

Cloud Logging filter: `resource.type="cloud_run_revision" AND (textPayload:"quizer_api_timing" OR textPayload:"quizer_start_timing" OR jsonPayload.message="quizer_api_timing" OR jsonPayload.message="quizer_start_timing")`. Compare server duration with client RPC duration; use stage breakdown for private start. Logs contain action labels, durations, counts, and status only; no credentials, IDs, answers or quiz text.

Manual verification: `npm ci && npm ci --prefix functions && npm run prepare:backend && npm test && npm run test:backend && npm run verify:static`. Existing GitHub workflow Quizer quiz-loading performance verification is manually dispatchable. Deploy only after checks and compare against baseline.
