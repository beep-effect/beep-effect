---
title: a root quality task warns when HEAD moved under it and keeps its own exit code
date: 2026-12-24
reversal: Delete src/commands/Quality/internal/CheckoutMove.ts, its test, that test's isolatedSuites entry in vitest.config.ts, its test-kit export and its paragraph in the runQualityTask JSDoc, then set run back to runRootTask(repoRoot, invocation) in runQualityTaskInternal.
governs:
  - src/commands/Quality/internal/CheckoutMove.ts#withCheckoutMoveReport
enforcedBy:
  - test/quality-checkout-move.test.ts#names both commits after a failed run and keeps its failure
  - test/quality-checkout-move.test.ts#reports the move after `beep lint` fails
---

On 2026-12-24 a repo-wide `bun run lint` on `main` failed 13 tasks. An automatic `git pull --ff-only` had moved the checkout 21 seconds into the run, to a commit that deletes 12 packages with a `lint:laws` script and the root script `check:model-first-slices`. Turbo had already planned those 13 tasks, and they were the ones that failed. The same command passed on the settled commit. Nothing in the output pointed at the pull.

A root task now reads `HEAD` before and after its run. When the two differ, a warning follows the task's output, names both commits and says to rerun. Nothing is printed for an interrupted run or when `HEAD` cannot be read.

The warning never changes the exit code. Committing work that is already on disk also moves `HEAD` and leaves every file as it was, so failing on any move would turn those valid runs red.

Rejected: holding `.git/index.lock` for the length of the run. It makes a pull fail rather than wait, and it blocks every `git add` and `git commit` in the checkout until the run ends. Also rejected: comparing `HEAD` before each step, which would stop earlier but would still leave a single long Turbo run, the case that failed, unguarded.
