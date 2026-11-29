---
title: "Scorecard now reports pickup and heavy wait; the replay stop condition is lifted"
date: 2026-11-29
lane: "t3/ci-main-verdict-replay"
reversal: "Delete this decision and set P1 back to pending if a listed scorecard field is found missing or wrong."
---

The SPEC "Stop Conditions" hold on slice 2 is lifted. Verified in `Certainty.schemas.ts` on `origin/main` b1fa54dd40c and on a certified 2026-11-21..28 capture: `firstWavePickup` (a `CiCertaintyDistribution` with `p95`), `admissionToHeavy.p95Minutes`, `mainCancels` (97 concurrency-queue, 0 explicit, 0 unattributed, 0 unread), `mainRuns[]` (201 rows), `replayInputs` (201 main merges; hosted jobs per main run p50 66, per PR run p50 47 and p95 68) and `mainRows[].committedAt`. The replay (`beep ci main-replay`) reads these from one cached corpus and never reads GitHub itself.

One corpus fact the replay depends on: jobs that end `cancelled` with an empty or null `runner_name` never held a runner. Counting them as occupancy put the hosted peak at 172 concurrent jobs against 60 to 61 distinct runners and the heavy load at 38.5 slot-hours a day; the replay gives them no pool, which brings heavy to 24.4 slot-hours a day and the hosted peak to the documented 60.
