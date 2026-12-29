---
title: Lint policy partitions its checks into ordered cost classes
date: 2026-11-28
reversal: Merge the cost classes back into one invocation.
governs:
  - src/commands/Quality/Tasks.ts#policyCheapTasks
enforcedBy: []
---

Lint policy runs ordered invocations over one shared plan. Cheap, precise gates run first, so a local run fails fast. Tasks with file inputs come next, then the state checks, then the typed profile at a bounded width.

A check that reads something other than files, such as git history, refs, the clock or the network, has no reusable result. Those checks, and the binary walkers whose inputs are not proven, always run unfiltered, locally too.
