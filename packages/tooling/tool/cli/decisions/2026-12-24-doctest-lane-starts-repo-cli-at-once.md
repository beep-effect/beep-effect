---
title: the doctest lane runs repo-cli and every other package as two Turbo runs side by side
date: 2026-12-24
reversal: Return one `turbo run doctest` step without a filter from doctestLaneSteps.
governs:
  - src/commands/Ci/CiLane.ts#doctestLaneSteps
  - src/commands/Ci/CiLane.ts#runCiDoctestLane
enforcedBy:
  - test/ci-lane.test.ts#plans the example type check and the full Turbo Doctest fleet as repo-cli and every other package, without a mode flag
  - test/ci-lane.test.ts#runs the complete documentation Vitest corpus without Git discovery
  - test/ci-lane.test.ts#still runs every other package and fails the lane
---

On a cold run with 45 packages, `@beep/repo-cli#doctest` was the longest task by far and took a Turbo slot only after 87 s, behind packages that finish in a few seconds. It then ran alone for the last 100 s of the lane. Turbo has no task priority, and a task waits in graph order for a free slot.

The lane therefore starts two Turbo runs together, one filtered to `@beep/repo-cli` and one to everything else. The second filter is the negation of the first, so the two always cover every package. A doctest task depends on no build, so the runs share no work. Each keeps the lane's width of 4; the first holds a single task, so at most five tasks run at once. That cold run used 49% of the host and 6.6 GiB of its 62 GiB.

Both runs stream their output, so a cancelled or timed-out job still shows how far each got. Turbo names the package on every task's lines. A red run does not stop the other.

Rejected: dependency edges that make small packages wait for `@beep/repo-cli`, which would tie their cache keys to it.
