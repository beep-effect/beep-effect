---
title: "Preserve ordered export targets and required lane expectations"
date: 2026-12-21
kind: checkpoint
reversal: "Revert the ordered-export correction and its fixture updates."
---

Export fallback arrays are traversed recursively for import closure and root purity. Publish mirrors preserve array length, fallback order and nested condition-key evaluation order; top-level subpath maps remain order-independent. Nine behavioral cases cover valid nested arrays, order/cardinality/shape changes, reversed conditions, harmless subpath reordering, hidden forbidden imports and root purity. Five new cases failed before correction. The focused suites pass all seventy-eight cases on Node and Bun. Node V8 covers 339/339 lines, 390/390 statements, 89/89 functions and 235/235 branches. Strict checker/test lint, Effect Vitest policy and CLI quick lint/typecheck pass. Source-only complexity diagnostics have no cognitive or cyclomatic ceiling violation and do not replace hosted Fallow proof.

The existing Repo Sanity goldens omitted the already-required model-first command. Both failures reproduced before updating the ordered expectations. Documentation-only paths now assert full labels and argv for both changeset-status values; standard paths assert both flag variants, exact model-first argv and shifted catalog/census positions. All 129 CI-lane tests pass without changing production lane enforcement or unrelated comments.

The original repo-cli property shard replay uses 400 runs, seed 20260708 and shard 1/2. It finishes with 932 passes and three unrelated lint-command thread-count assertion failures: the synchronous expectation derives one worker while the command reads the real host budget of three. Those three assertions pass in a child test home without a host-budget file. The control uses installed runtimes directly after an initial mise trust refusal prevented test execution; no real config, credentials or CI environment simulation changed. The parent owns hosted verification; this is not a green full-shard claim. No additional full shard was run after this attribution. Earlier partial execution was interrupted and its log is retained privately.

Baselines, coverage floors and enforcement boundaries are unchanged. Runtime primary-export value-kind assertions remain outside P1 step 3. Landing order remains doctrine #3391, scaffolder #3394, checker slice, then step 4 generators. Parent owns publication, hosted follow-through and integration.
