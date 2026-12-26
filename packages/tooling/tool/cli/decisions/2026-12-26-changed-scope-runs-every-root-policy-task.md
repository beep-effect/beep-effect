---
title: A changed-scope policy run starts every root policy task, and quick scans are never cached
date: 2026-12-26
reversal: Revert the commit that added this file; it also restores the policy fingerprint, its Turbo tasks and the scope planner.
governs:
  - src/commands/Quality/Tasks.ts#rootPolicyGraphStep
enforcedBy:
  - "test/lint-policy-scope.test.ts#runs every root policy task unfiltered at the full policy width when a base is given"
  - "test/root-tasks-turbo-inputs.test.ts#replays every cached root task when the code or the pinned tool that scans for it changes"
---

The policy fingerprint listed every source file of every scanner in `turbo.json`, so that a cached scan ran again when its scanner changed. Any added or deleted CLI file rewrote thousands of generated lines, and the changed-scope planner needed the same list to know when to widen a run.

A repository scan that takes a few seconds now has `cache: false`. Its result cannot be stale, so nothing has to list its code. A scan that stays cached declares inputs that already hold the CLI sources and `bun.lock`.

The changed scope starts the root policy tasks without `--affected`. Turbo selects affected tasks by declared input, and the inputs of an uncached scan do not name its code, so `--affected` would skip a scan whose code alone changed. Only the deprecated-API lint keeps a changed scope. Turbo selects its packages from their own sources, their dependencies and the root files that change type resolution.

Rejected: whole-CLI globs on each quick scan. Any CLI edit would still run them all, and a missed import outside the CLI would leave a stale pass.

Accepted cost: about 20 seconds of processor time in each policy run, measured scan by scan on a workstation.
