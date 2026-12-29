---
title: Heavy lanes run on every ready pull request
date: 2026-12-26
reversal: Bring back a label that starts the heavy lanes, with a job that reads it.
governs:
  - src/commands/Ci/CiLane.ts#CI_LANE_DESCRIPTORS
enforcedBy: []
---

Benjamin ruled that a pull request opens as ready, that the label `owner-merge-hold` stops the merge while work goes on, and that a draft gets only the light checks. No label starts heavy checks for an outside contributor.

- The job `heavy` in `check.yml` carries the whole rule as its condition: every run that is not for a pull request, and a pull request that is not a draft and comes from this repository.
- The heavy lanes of a fork's change run only after somebody with write access has read it and pushed it to a branch here, because those lanes run on our own runners.
- Each lane in `heavy.yml` has the same condition as the calling job. A pull request can change its copy of `check.yml` but not `heavy.yml@main`.
- The label `ready-for-heavy` starts nothing. Only the job that opens the pin pull request for the CI binary still sets it.
