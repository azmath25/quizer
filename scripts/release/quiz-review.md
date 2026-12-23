# Review of a question or extracted quiz

The branch contains the Mimo graph and Quizer client. Nothing in the build publishes the graph. The v3 review graph is independent of the general v2 audit chat. It pins the registered gemini_test alias for Gemini 3.8 Flash without a task router or fallback.

## Release after approval

1. Check the Mimo document ledger still groups reservations and settled usage by the four-part key `doc:<document UUID>:audit:1`. The compatible Mimo revision is `e52f7efdce9ace468bd10e4e461d91db0364d398`. Verify that the shared Quizer document cap is $1. Leave automatic checking disabled if this has changed.
2. With the functions dependencies installed and the intended Cloud Shell account selected, run `node scripts/release/check-router.mjs --publish-quiz-review` at the repository root. This validates the granted v2 graph and model before granting the v3 workflow to the same project. It refuses a conflicting version.
3. Enable `QUIZER_MIMO_FINAL_REVIEW=true` in the Quizer functions environment to opt in to one automatic review per new completed private quiz extraction. Deploy the changed functions (mimoAiHub, mimoBatchSweep, mimoBatchStatus and mimoBatchList) and hosting together. Preserve existing pins and settings. Omit the flag to keep paid background checks disabled. To stop new reviews remove the flag and redeploy the sweep and status functions. Existing reservations may still settle.
4. On an approved test document, check that the draft opens while the check is pending, review the versioned report in Documents, and confirm one audit reservation against the original job. In Edit text · AI review, try a saved question, compare options, and verify closing without saving leaves the draft untouched.

The background review checks the text, choices, keys, solutions, missing-figure notices and cross-question consistency in a single snapshot of up to 100 questions and 180,000 UTF-8 bytes. It does not see the PDF pixels. Partial imports and unsupported budgets skip this step. Image imports require sufficient unreserved budget. A missing or malformed report is never counted as success. A manual suggestion is a separate teacher action limited to $0.10. Only an explicitly selected, teacher-owned diagram is uploaded. Rendering a proposed TikZ picture uses the existing administrator-only compiler.
