---
title: "Window 6 annotates lane-affecting events instead of restarting"
date: 2026-11-29
lane: "docs/ci-lane-economics-window-6-preview"
pullRequest: 3695
reversal: "Delete this decision; window 6 then restarts at its first lane-affecting event under SPEC.md's window rule"
---

The CI goals driver ruled at 2026-11-29T10:47Z, under the operator's 2026-11-26 override that puts throughput ahead of single-variable measurement hours, that window 6 (2026-11-26T21:10Z to 2026-12-03T21:10Z) does not restart and does not hold merges. This overrides, for window 6 only, the SPEC rule that a ruleset, job-graph or runner-allocation change inside the window restarts it.

Every required-lane event inside the window is annotated with its instant instead: the squash commit's committedAt for a merge, the live apply time for an infrastructure change. The preview and the census split the wait and duration series at each annotated event and report each segment on its own, so a change such as the heavy-pool cap raise from 2 to 5 is read as a segment boundary, not mixed into one p95.

Why: holding merges for a week to keep one variable fixed stalls the queue the window measures. Segments keep each configuration readable without stopping work.
