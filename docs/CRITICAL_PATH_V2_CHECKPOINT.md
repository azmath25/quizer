# Quizer critical-path v2 — implementation checkpoint

Branch: performance/critical-path-v2 (from ai). No production deployment or database migration.
Scope: optimize normal 1–100 problem quizzes; do not change legacy quiz limits.

## Implemented
- Server-only single-flight cache of fully verified immutable publication bundles, keyed by entire validated manifest, expiry 120s, maximum 12 entries and estimated 48MiB (3x serialized bytes). Permission checked before every cache access; fresh mutable state remains authoritative. Cache is per warm process, not shared across instances. Failure is not cached.
- Request-scoped read reuse via AsyncLocalStorage for questions and results only. Reuse actor/attempt/revision document snapshots within the request, not between requests. Mutable commit/fresh image permission checks are not bypassed.
- Batch Firestore saved-answer reads with getAll and ordered mapping; parallel content/answer read.
- New private attempts allowing backtracking return first question plus up to 99 further student-safe items under 1MB combined item budget; frontend seeds local cache. No-back exams still receive first question only. Legacy/resume paths unchanged.
- Concurrent bounded draft source reads and batched slot reads; retain final version/ownership validation.

## Verification
Six isolated cache checks passed (single flight, reuse, expiry, eviction, failed read, oversized bypass). Node regression file added. Full Node suite, emulator, browser, production timing not run. No claim of measured end-to-end speedup.

## Required next work
1. Verify full branch, inherited frontend changes and existing secure-start/reader/legacy/worker regression suite. Add integration coverage for 1/20/100 initial items, no-back, result redaction, revoked/disabled users, resume and receipt replay, byte ceiling, concurrent requests, immutable cache and image scope.
2. Profile live-equivalent cold/warm phases, one problem first. Measure storage reads and repeated auth. Finish initial/resume image manifest and answer sync; keep all grading keys server-side. Evaluate scoped grants only after measurements.
3. Move import orchestration to durable server intake + sealed manifest + leased worker. Browser may leave only after accepted complete input. No fake background continuation.
4. Batch pinned Neon reads rather than just bounded concurrent reads; preserve authorization and legacy fallback.
5. Review and deploy only after acceptance; no merge to main/ai and no GitHub Actions run in this checkpoint. Mimo architecture follows Quizer performance verification.

Decisions: no new database, WebSockets, custom authorization tokens, or hard 100-question product cap in this first implementation. Existing immutable bundle format retained as an incremental migration path; no split physical student/grading objects yet.
