---
title: Repo Sanity collects its checks in one lane body that reports every red
date: 2026-11-26
reversal: Restore the workflow policy step and the Shadcn Lint job in check.yml, and drop the matching steps from the lane body.
governs:
  - src/commands/Ci/CiLane.ts#ciLaneStepsForTesting
enforcedBy: []
---

A separate workflow step ahead of the lane skips the whole lane when it is red and hides every other finding. The lane body collects all its checks and reports every red in one run. `workflow-lint` and `lint:shadcn` are steps in it.
