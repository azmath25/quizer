# Quizer + Mimo: task execution and context engineering — proposed design

Branch implementation is in progress. The December 15 checkpoint below records what runs today. The contract describes the intended end state. Extend existing Router, draft.plan, memory-store, compact-memory, typed execution and job infrastructure instead of replacing them.

## Contract

One Auto UI; keep chat.general internally. Recognize explicit deterministic reads/edits locally. Ambiguous requests get one bounded intent/plan call where feasible. Reuse an existing valid plan. Ask for clarification only when target/intent is materially ambiguous. Destructive/publish actions require existing authorization and confirmation. Context Manager is primarily deterministic server logic, not another paid AI step.

## Artifact and execution state

Store a durable generation task with original request, normalized requirements, total and per-topic/type/difficulty quotas, stable requested slots, accepted question revision references, compact fingerprints, status, budget and retry counters. Keep chat transcript independent of the artifact. Existing quiz data stays in Quizer; Mimo executes bounded work units and returns typed results, not entire quiz copies. No new storage provider. Design schema and migrations before implementation; exact table placement is not approved yet.

For 30 questions, generate only missing slots in adaptive small batches, validate syntax/schema/key and duplicate candidates, persist accepted revisions idempotently, count by accepted slot and quota, and retry only gaps. Stop on finite budget/retry/cancel/no progress; retain partial results explicitly. Finalize only when all requested requirements are satisfied or user approves a partial result. Do not claim mathematical correctness merely from structure or count. Task progress comes from stored state/events, not inferred thinking. Avoid increasing per-run caps automatically.

## Targeted follow-up

For 'make Q29 harder without changing topic', resolve the authorized active artifact/version, map position 29 to stable item and revision, retain quiz constraints and fetch only Q29 statement/options/key/solution, plus relevant neighboring question fingerprints or short excerpts. Do not send raw database IDs to model: use server-local aliases. If necessary expand exact evidence on demand. Ask for a scoped replacement/patch, not entire quiz. Server checks target and allowed fields, validates structure and mathematical review needs, checks duplicates and expected version, previews diff, applies existing approval policy. Unchanged question revisions must remain identical. Retry on version conflict only after explicit re-read; never overwrite concurrent edits.

## Context selection

Priority: current user request and task rules; authoritative target revision and exact selected content; explicit constraints/corrections; unresolved task state; relevant recent turns; optional summaries. Keep raw transcript for history, not default prompt. Structured task manifest has exact counts/versions/status and is updated by code, not lossy AI summaries. Conversation summary stores durable goals, user preferences and unresolved decisions, with source turn watermark. Artifact summaries carry version/hash and are invalidated after edits. Summarize only when context pressure/reuse makes it worthwhile; never summarize the exact statement or answer that is being edited. Existing periodic memory logic should be revised with measured token budget; deterministic reads should not trigger paid compaction. Failed summary cannot erase history.

Router receives request + minimal authorized candidate titles/counts/focus and attachment type; general chat gets compact relevant dialogue only; generation receives batch quota and selected duplicate descriptors; edit gets exact selected question and constraints; checker gets only data necessary for that check. Do not include raw full documents or all solutions in each call. No provider access to arbitrary DB, private credentials or other users' records. Keep stable versioned system prompt prefix and narrow output schema; apply provider-specific prefix caching only when supported and measure hits. Reserve output space based on actual model limits; never silently cut mandatory input at a character cap. Use bounded escalation when context insufficient. Track actual input/output/cached tokens, total calls, per-stage cost/latency, duplicate rejects, accepted count and final fulfillment. Proposed token targets are tunable, not hard guarantees.

## Baseline before this checkpoint

functions/src/mimo/ai-hub.js originally assembled memory/history and sliced some context to 4000 characters; memory-store.js and compact-memory.js already implement bounded periodic summaries; draft-agent.js already supports selected question positions and version-pinned chunks. Preserve these foundations and replace broad slicing with budgeted selection. Task 89 recovers a valid TeX prefix but does not generate missing questions. Mimo typed flow/worker manager provide execution primitives; use bounded parent orchestration rather than assume arbitrary graph cycles are supported.

## Acceptance

30 requested, 24 valid, resume missing 6 and verify exact quotas; repeated model answer does not consume a slot; budget exhaustion leaves partial artifact; Q29 edit only touches that revision; concurrent reorder causes conflict; latest correction overrides stale summary; selected long LaTeX survives without truncation; standard retrieval remains zero paid calls; greeting/general chat avoids router when deterministic; compare measured tokens and quality with baseline. Offline first; paid tests only with explicit release/test budget.

## Public design references (not claims about ChatGPT private implementation)

- OpenAI conversation state: https://developers.openai.com/api/docs/guides/conversation-state
- OpenAI compaction: https://developers.openai.com/api/docs/guides/compaction
- OpenAI prompt caching: https://developers.openai.com/api/docs/guides/prompt-caching
- Anthropic context engineering: https://www.anthropic.com/research/effective-context-engineering-for-ai-agents

## Stable master tasks

- 90. Request Understanding / Task Planner: Fast deterministic path; ambiguous intent through one bounded Mimo router; explicit objective and constraints.
- 91. Quiz Topic Distribution Planner: Exact topic/difficulty/type quotas; deterministic arithmetic, one planner only where necessary.
- 92. Batch-based Quiz Generation: Generate bounded missing slots; shared budget; save accepted checkpoints.
- 93. Duplicate Question Checker: Exact hashes and normalized mathematical fingerprints; candidate near-duplicate comparison, review ambiguity.
- 94. Question Count Checker / Missing Question Recovery: Count accepted unique slots against per-topic quota; retry only missing slots under finite budget.
- 95. Incremental Artifact Storage / Final Merge: Persist individual question revisions and ordered manifest; no full quiz in chat reply.
- 96. General Chat + Auto unification: One user-facing default; keep backend chat.general capability and explicit shortcuts.
- 97. Real Task Progress / Plan details: Actual stage events, counts, budget state and approval; no fabricated progress or hidden reasoning.
- 98. Final Request Fulfillment Checker: Compare explicit requirements to validated outputs; mark partial when unmet.
- 99. Context Manager / Efficient Transfer Routing: Server-owned context selection per capability, authorization and version checks; no full history by default.
- 100. Versioned Quiz Artifact / Stable Question References: Map display number to stable slot and expected revision; separate read/edit focus; manifest and revision-aware summaries.
- 101. Targeted Quiz Patches: Return scoped operations; validate touched fields, duplicate risk, mathematical correctness review and concurrency; diff before save.
- 102. Layered Memory and Context Compaction: Separate raw history, compact conversation state and deterministic task manifest; summarize on measured pressure, not every step.
- 103. Prompt Budget / Caching / Output Reservation: Per-mode token budgets, mandatory evidence never silently truncated, stable prefixes where supported, actual usage metrics.
- 104. Workflow Context Handoff: Pass artifact references, accepted slot IDs, quotas and compact result records; fetch necessary source just-in-time.
- 105. Context Efficiency Acceptance: Compare tokens, cost, latency and task fulfillment for Q29 edits, 30-question recovery, follow-ups and ordinary chat; no paid tests by default.

## December 15 implementation checkpoint

The branch is based on 00a6149. The production code, database and Mimo workflows were left unchanged in this round.

### Connected Quizer paths

- **90, 96** — Auto is the common entry point. An explicit read, an unambiguous greeting, a PDF discussion, a supported quiz creation command or a supported Q29 edit can bypass paid classification. Auto still uses a bounded Router for ambiguous intent. A greeting may require a general chat response. A read or a simple point change needs no model.
- **89, 93, 94, 97, 98** — The chat card and typed results check parsed prompts against an unambiguous requested count even if TeX ends cleanly. Repeated prompts are flagged for review without changing the original source. The teacher can decline the partial import. Pending labels use the job receipt. No completion percentage is inferred.
- **99–101** — The draft version seen in chat travels separately from the multi-part edit cursor. The server resolves authorized slots and choice aliases, checks pinned revisions, and rejects out-of-scope operations. The existing private draft save verifies the expected version after diff approval. Duplicate warnings cover inspected statements only. Review the mathematics independently.
- **102–103** — Preserve exact evidence or stop before inference. Use complete recent messages within soft history envelopes of 2600 UTF-8 bytes for general chat, 1400 for quiz generation and 1800 for other modes. Existing input limits still apply. Local reads are excluded before selecting recent history. For short conversations the summary claim can wait for six eligible turns. From three turns onward, 2600 bytes across the bounded segment also qualify. Deferral leaves the watermark unchanged. These thresholds are initial tuning choices.

### Batch execution and storage for 91–95, 97–98 and 104

Batch generation is **off by default**. The same release must configure QUIZER_MIMO_NEXT=true and QUIZER_MIMO_QUIZ_BATCH=true on the hub and the existing scheduled worker. No flags were enabled in production. Auto and explicit Quiz use the shared planner for supported new text requests of 7–100 questions. Short requests, revisions, selected messages and attached sources keep their existing paths. Editing a whole draft still has a separate 60-question limit.

For example, “30 suallıq quiz hazırla: 10 asan cəbr, 12 orta həndəsə, 8 çətin ehtimal” creates three groups requiring 2 + 2 + 2 calls. Explicit counts must add up. Unspecified counts share the remaining slots. The grammar covers selected English and Azerbaijani forms. Review the labels and counts before accepting. This path uses only the current request, with no prior conversation or classifier for recognized commands.

The authenticated quiz.plan action returns groups, minimum and maximum calls, cost ceiling and a digest covering owner, thread, request, quotas, workflow policy and transport. Only quiz.start with the same digest registers a job. One group of 30 needs five calls of six, with at most two recovery calls. At the default USD 0.05 cap per run the task can reserve up to USD 0.35. The hard task ceiling is USD 1.00. This is an implementation choice for this feature. It does not enforce a monthly or account-wide dollar limit.

1. Normalize a teacher-approved request into positive quotas by topic, difficulty and type. Split only an unspecified remainder, rejecting inconsistent totals. Each numbered slot has a stable position, group, attempt count and optional revision digest.
2. Atomically reserve a call against the expected manifest version, job limit and shared micro-USD ceiling. Send only one group, at most six missing slots, and up to eight short prompts to avoid. Never raise the existing per-run cap. A reservation is a worst-case commitment independent of invoice totals.
3. Accept a valid prefix, reject duplicate statements and invalid keys, and persist only newly accepted question revisions. Retry gaps only. Two consecutive empty rounds, three attempts at a slot, cancellation, a call limit or a budget stop end ordinary scheduling. Keep an unknown outcome in attention until reconciled. Reject stale completions.
4. Verify revision digests and merge in slot order for private review. A partial merge requires explicit approval. A full structural count does not verify topic, difficulty or mathematical correctness.

Server records under mimoChatJobs/{job}/generation/{task} use the existing deny-by-default Firestore rules. The server rechecks owner and teacher access.

| Record | Unique key | Required contents |
|---|---|---|
| Generation task | owner + task | Thread, original request, quotas, ordered slots, version, status, shared cap, reservations and counters |
| Batch receipt | owner + task + call | Expected version, requested slots, idempotency key, external run reference, outcome and timestamps for usage matching |
| Immutable revision | owner + task + slot + digest | Parsed question, validated key, source receipt and fingerprint |

### Transactional checkpoint adapter for 92, 94, 95 and 104

The server module functions/src/mimo/quiz-checkpoints.js accepts a private Firestore collection supplied by the caller. The job runner supplies the collection and exposes only owner-authorized actions via mimoAiHub. The authenticated owner and current teacher role are checked inside every transaction. The winning claim returns a single work item and a stable request ID. Each subsequent delivery for that version returns progress only. A worker must dispatch outside the transaction and bind the provider run ID to the reservation. The completion transaction stores the receipt, new revisions and manifest together. Replaying the same result returns its original receipt. Conflicting content is rejected.

Chat status polling and the existing five-minute sweep advance the same state. Each tick starts at most one new batch per job. The sweep checks the Firebase account and role again. Local quota saturation defers dispatch. The teacher quota transaction remains authoritative. A transport failure with an unknown outcome stops automatic submission. An unbound reservation is held after 150 seconds. Operators still need to reconcile ambiguous receipts. Cancellation stops new claims and requests cancellation of an already bound run. A remote charge can still occur.

The transcript stores a short summary. quiz.review checks the owner, thread and version, reads ordered immutable revisions and round-trips generated TeX through the parser. Partial review needs explicit acceptance. Studio passes the result to the existing private upload preview. Publication and linking a saved draft remain teacher actions.

Run node --test tests/integration/quiz-checkpoints.test.mjs against a loopback Firestore emulator after npm run prepare:backend. The initial four scenarios cover concurrency, authorization, cancellation, delayed receipts and the hub-to-scheduler flow using mock Mimo and memory storage. The last test confirms no run before approval, a 24/30 pause after four requests, recovery of slots 25–30 after a simulated minute and private review after exactly five submissions. No live Mimo call was made.

### 38, 95 and 104 — Preview lifetime, deletion and failures

Generated questions are temporary private previews. New jobs receive a 30-day deadline when processing ends, including cancellation, attention or blocking. The confirmation describes the deadline and Jobs shows the expiry date. Archiving preserves the original deadline. Saving a separate draft keeps that draft independent of preview cleanup. No existing live records were edited. Legacy jobs without a deadline are not expired retroactively.

- **Delete preview** removes the manifest, the per-call receipts and the question revisions in one Firestore transaction. The task key is derived from the authorized owner and parent job. Cleanup also finds the child records if the manifest is already absent. The existing bounds are 100 receipts and 100 revisions. Excess children stop cleanup for investigation. Only owner, request identity, digest, creation time and deletion state remain on the job to prevent replay. The separate billing ledger is unchanged. Export usage before preview deletion if reconciliation needs these receipt IDs.
- **Delete conversation** first checks ownership and refuses active generations. An owner-scoped Firestore record in mimoQuizCleanup closes the thread to new batch starts and records pending deletion. The Neon message deletion is idempotent. The worker removes draft links, then deletes up to four previews per pass, leaving imported drafts, quizzes and unrelated jobs untouched. A failure between services leaves the request queued. The final marker retains only a closed flag under the hashed key.
- **Scheduled cleanup** runs in the existing five-minute sweep. Each sweep processes up to three pending threads and five expired jobs. Expiry immediately blocks new review requests even if deletion is delayed by backlog or outage. Failed cleanups are deferred for retry. Monitor quiz_cleanup_deferred, quiz_delete_deferred and quiz_expiration_deferred. A direct list hide does not delete questions. The existing default Firestore rule denies browser access.
- **Interrupted generations** can expose only verified accepted questions through Jobs → Review saved questions with explicit partial approval. If a new chat never saved a turn, the partial preview has no chat link. Review verifies the parent, current role, version, slot order and revision hashes. A damaged record blocks import. Late workers verify the parent in the checkpoint transaction and cannot recreate deleted previews.
- **Transport failures** retry only reads of the same run. After transient errors the earliest next reads are 15, 30 and 60 seconds later. Four consecutive failures stop automatic polling. A mismatched receipt, rejected output or uncertain submission never triggers a replacement POST. Remote cost and cancellation uncertainty still require reconciliation.

The six additional emulator scenarios cover expiry and replay, cross-store interruption, partial review, unknown submission and run mismatch, transient recovery and corruption, and multi-pass cleanup. Mimo and the SQL adapter are simulated for these scenarios. The PDF path normalizes Windows line endings and maps recognized compiler line numbers to question and option without returning raw compiler logs. The real Functions and Equations quizzes still require an authenticated test.

Before enabling the feature, validate the pinned quiz workflow and both service identities, review the 30-day policy, test with real teacher sessions and reconcile usage. Stop new submissions before draining jobs or changing the workflow policy. A policy change during generation prevents the next dispatch.

### 103 and 105 — Offline usage reconciliation

Run `node scripts/quiz-usage.mjs < private-export.json` locally. Pass one JSON object with `projectId`, `receipts` ordered by numeric call and `pages` containing authorized Mimo /v1/usage responses. Keep these files outside the repository. No credentials or network access are needed. Each receipt supplies call, maxMicros, runId, optional usageRunId for typed jobs, createdAt, settledAt and result.accepted. The script limits matching to the selected project and run IDs, deduplicates overlapping provider request IDs and never outputs the IDs or prompts.

The output reports recorded call costs in millionths of a dollar and input, cached input and output tokens. Cached input is a subset of input. Per-batch elapsed time includes queueing and polling. Exit code 2 flags missing runs, unknown charges or costs above a cap. Exit code 1 indicates malformed or conflicting records. A partial page export can omit calls, and the endpoint excludes invoice-only adjustments from its calls array. Reconcile with the ledger before drawing billing conclusions.

### 105 — Offline evidence

Use npm run prepare:backend before the Functions tests. The focused cases are in functions/test/task-context.test.mjs, functions/test/quiz-task.test.mjs and functions/test/mimo-ai-hub.test.mjs. The synthetic chat fixture has a 1600-character summary and four 650-character messages.

| Scenario | Observed result |
|---|---|
| Greeting | Serialized JSON fell from 4478 to 63 UTF-8 bytes |
| Follow-up | Serialized JSON fell from 4494 to 1441 UTF-8 bytes |
| Q29 of 60 | One selected question, one mocked proposal, zero raw choice identifiers in the prompt |
| Points only | Zero model calls, one version-checked draft save |
| Resume 24 of 30 | Only slots 25–30 were requested. All first 24 revisions were preserved |
| Short but well-formed result | One of 30 displayed with 29 missing. Declining review kept the user in chat |

The byte comparison excludes provider wrappers and system prompts. Actual input, output and cached tokens, provider latency, billed cost and answer quality require separate measurements. No paid model or live sign-in was used.

### 103 and 105 — Gemini implicit prompt caching, 16 December 2026

Quizer serializes authorized evidence, bounded chronological history and the current user message in that order. The prompt template stays in front of this envelope. For batch generation, routing, result explanations and draft plans the server already supplies an instruction first. A batch reuses the same instruction and task description before its changing slots and previous-question hints. Existing quota reservations keep their original serialized bytes on replay. New requests retain the same field set, access checks, image binding, limits, idempotency keys and budget reservations.

[Gemini implicit caching](https://ai.google.dev/gemini-api/docs/caching?generate-content=true) depends on the selected model, its token threshold and a matching prefix. Never pad short prompts, replay paid work, include additional private history or reduce the maximum cost reservation to force or anticipate a hit. No shared response cache, cache creation API, session routing override or extra model call is introduced.

Mimo backend [6151a30](https://github.com/azmath25/mimo-backend/commit/6151a305c880de27076e5c8ca541ffdc362dbd45) exposes `page_cache_by_workflow` in the existing authenticated `GET /v1/usage` response. Each group covers one model and workflow on the selected page only. Divide hits by reported calls for hit rate and cached input by reported input for token share. An omitted or invalid counter is unknown. The estimate uses the difference between the full and cached input rates in the saved price snapshot multiplied by cached tokens per million. A hit without a reliable USD rate has null savings. The figure excludes output and any separate fees. Recorded cost already includes the configured read rate.

For a task spanning pages use the offline reconciliation command above. The `cache` object deduplicates provider requests and reports coverage, hit rate, token share and estimated read savings in USD. Check unknown calls, missing runs and unpriced hits before interpreting totals. Older exports still support raw token counts. Verify against normal traffic after an authorized release. No paid probe is needed.

An offline `math.solve` example used the same 130 copies of a recurrence and two short history rows with two different questions. The shared prefix grew from 1,144 to 4,752 UTF-8 bytes after rendering the Mimo template. The complete prompts stayed at 4,772 and 4,776 bytes. These are byte counts. A provider token count or cache hit cannot be inferred from them.
