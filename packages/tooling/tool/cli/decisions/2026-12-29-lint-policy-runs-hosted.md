---
title: Laws runs lint-policy on GitHub-hosted Ubuntu after Change Profile
date: 2026-12-29
reversal: Remove lane_skips and the Laws job, restore the Heavy success requirement and move the descriptor and readers back to Heavy / Lint Policy.
supersedes: 2026-12-24-hosted-policy-steps-run-abreast.md
governs:
  - src/commands/Ci/CiLane.ts#CI_LANE_DESCRIPTORS
  - src/commands/Pr/internal/BehindGate.ts#BEHIND_GATE
enforcedBy:
  - test/ci-lane-jobs.test.ts#keeps each lane's reporting job, workflow, required flag and heavy routing
---

The fleet spent about 63 seconds on policy after a median 88 seconds in queue.
In run 52456546554, two rounds of full, broad and narrow jobs on ubuntu-24.04 took
54 to 73 seconds each and at most 3.7 GiB. No job ran out of memory.
Run 52455734375 failed on lint errors. The smaller runner keeps the staged policy plan.
Gate requires Laws on code and a skip on documentation. The reusable workflow
retains the fleet lane for older callers and rollback.
