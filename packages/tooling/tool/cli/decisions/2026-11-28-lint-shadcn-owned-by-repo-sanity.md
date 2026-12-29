---
title: Lint Policy state checks leave lint:shadcn to Repo Sanity
date: 2026-11-28
reversal: Add lint:shadcn back to policyStateTasks and remove the ci:repo-sanity:shadcn lane step.
governs:
  - src/commands/Quality/Tasks.ts#policyStateTasks
enforcedBy: []
---

`lint:shadcn` has one hosted owner, the Repo Sanity lane. A second place in `policyStateTasks` would run the same check twice on every pull request.
