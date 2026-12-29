---
title: "Heavy lanes run on every ready pull request"
date: 2026-12-26
reversal: "Revert the commit that deleted heavy-admit.yml. It brings back the label rule, the job Heavy Admission and `ci admission`."
---

Benjamin's answer to question 7 of the CLI round: a pull request opens as ready, the label
`owner-merge-hold` stops the merge while work goes on, a draft gets only the light checks, and no
label starts heavy checks for outside contributors. It replaces the label rule of 13 November.

What follows from it:

- The job `heavy` in `check.yml` carries the whole rule as its condition: a push to main, a merge
  group, or a pull request that is not a draft and comes from this repository. The workflow
  `heavy-admit.yml`, the job Heavy Admission and the command `ci admission` are gone, so each pull
  request run has one job less in front of the heavy lanes.
- The label `ready-for-heavy` starts nothing. The job that opens the pin pull request for the CI
  binary still sets it, and the list of labels keeps it until that job is rewritten.
- A stack layer, and a pull request from a worker machine, open as ready with
  `owner-merge-hold`. They were drafts with the label before, and a draft now runs no heavy lane.
  Yeet opens a draft, sets the label and then marks it ready. A failed call leaves a draft, which
  nothing merges, so there is never a moment when the pull request is ready and not held.
- The heavy lanes of a fork's change run only after somebody with write access has read it and
  pushed it to a branch here. Those lanes run on our own runners. Each lane in `heavy.yml` has the
  same condition as the calling job, because a pull request can change its copy of `check.yml` but
  not `heavy.yml@main`.
- `yeet ready` asks a draft for no green `Heavy / *` run, because those lanes start at the flip.
