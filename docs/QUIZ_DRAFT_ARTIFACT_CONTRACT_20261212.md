# Native quiz-draft artifacts and asynchronous imports
Status: proposed contract, not implemented API. 2026-12-12.

## User-visible contract
PDF/image extraction produces an editable quiz draft artifact. The same owner-scoped artifact can be opened from chat, Documents, Create Quiz, or Add Problems. A chat message references the artifact ID, not duplicated LaTeX or a separate quiz. Desktop may use an editor pane; mobile uses the existing full-screen editor. Preserve Quizer branding, mathematical cards, figures and existing editing controls. Saving and publishing are distinct explicit operations.

## Versioned output
Extend the existing Mimo typed-output envelope with a quiz_draft payload (proposed schema mimo.quiz_draft.v1). Do not introduce a parallel orchestration format. Required logical fields: artifact_id, revision_id, parent_revision_id, task_id, workflow_run_id, producer, owner/project scope, status, source reference and hash, title, quiz settings, ordered stable question IDs, question content and answer/grading records, typed figure references, per-question source provenance, quality status, review state, created_at, updated_at. Preserve original TeX and generated TeX separately. Figures carry source page/region references and independent reconstruction revision IDs. Store large bytes in existing object storage and reference them through authorized API routes. Validate actual schema against existing contracts before implementing. Never expose protected answers or provider credentials to students.

## Lifecycle
extracting -> draft_ready -> teacher_review -> approved -> importing -> saved_private. Failures and targeted revisions remain recoverable. A teacher may change selected questions, figures or settings before approval. Subsequent revision requests target selected artifact components; they do not rerun unrelated pages. Existing exams remain pinned to published revisions. The artifact is not a published quiz.

## Integration
Mimo owns extraction task and immutable output revisions. Quizer owns editable quiz draft and final persistence; establish a stable artifact-to-draft mapping with authenticated owner and revision fences. Reopening or retrying returns the same mapping for the same accepted revision. Do not import duplicate bank problems. Keep original source, images and canonical structured questions intact. Use the existing approved-import pathway as an interim adapter, not as the final artifact service. Persistent chat references and cross-surface reopening require real backend storage and authorization.

## Performance
Keep metadata-only and no-op saves cheap. Optimize exact pinned revision reads with batched queries and deduplicated asset checks. Preserve all version and ownership checks. Large imports should submit a validated manifest to a durable queue and resume after tab closure. Administrator controls worker capacity; Workflow Managers decide dependent work; workers persist receipts and progress. Do not parallelize current import mutations blindly: they share a Firebase job ledger and transaction coordinator. Move to worker-owned resumable batches after a focused integration verification. Instrument warm/cold latency and stage durations, excluding private content, keys and tokens. No automatic full CI or paid model calls. No Vercel.

## Acceptance
PDF yields one native artifact; reopen from each authorized surface; edit a question and figure without duplicating the artifact; save private draft; add selected problems to existing draft; preserve reviewed source and figures; reject stale revision updates and other-owner access; browser closure does not stop accepted background import; replay produces no duplicates; publication remains explicit.
