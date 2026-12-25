---
title: the Labs lane runs the full labs glob in CI and in local replay
date: 2026-11-26
reversal: Split the lane into one invocation per task or add --affected, and give each invocation its own input digest.
governs:
  - src/commands/Ci/CiLane.ts#ciLaneStepsForTesting
  - src/commands/Ci/CiLane.ts#ciLocalLaneFlags
enforcedBy: []
---

The lane is one bundled Turbo invocation over every lab. Its input digest is the fold of every check, lint and test task hash that its own run summary holds, so local replay passes `--summarize` as the hosted lane does.

The lane takes no `--affected` even though the pinned clients intersect the affected set with
positive filters; its contract is the full labs set.

Rejected: three lanes, which cost three hosted setups for one context that is not required.
