---
title: Lint policy partitions its checks into ordered cost classes
date: 2026-11-28
reversal: Follow goals/time-to-certainty/research/c3-lane-task-table.md, decisions D2 and D10.
governs:
  - src/commands/Quality/Tasks.ts#policyCheapTasks
enforcedBy: []
---

Anchor for `goals/time-to-certainty/research/c3-lane-task-table.md` D10 (ordered invocations over one shared plan, cheap gates first) and D2 (non-file-state lanes are non-reusable, so they and the uncertified binary walkers run unfiltered even locally).
