---
title: a lane's selection dry run never asks the remote cache
date: 2026-12-24
reversal: Build the selection arguments with directTurboArgs again.
governs:
  - src/commands/Ci/CiLane.ts#turboSelectionArgs
enforcedBy:
  - "test/ci-lane.test.ts#keeps affected selection shaping out of the exact package execution"
---

A partitioned lane and the check census ask Turbo which packages a run selects, and read only the package, task and command of each planned task. Turbo also reports each task's cache state, and with remote reads on it sends one request per task to find it. Counted against a stub cache server: 203 requests for 200 tasks. Run 51704780716 spent 11 to 24 seconds of every Test Unit job there.

With `--cache=local:r` the same dry run sent no request, took 0.7 seconds, and returned the same tasks with the same hashes. The run that follows keeps its own cache mode, so remote hits are unaffected.

Rejected: `directTurboArgs`, which picks the cache mode an executing run needs.
