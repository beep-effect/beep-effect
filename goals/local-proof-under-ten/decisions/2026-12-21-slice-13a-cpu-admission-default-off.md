---
title: "Slice 13a implements the default-off CPU admission term"
date: 2026-12-21
kind: checkpoint
lane: "feat/sche-cpu-13a-20261221-worker"
reversal: "Keep cpu off to restore memory-only admission; revert the slice to remove the additive implementation."
---

Implemented SCHE-02 slice 13a against origin/main 429877dbf4, including the required upstream commit. The lane began clean with no stash entries or interrupted proof processes. Upstream source and packet decisions confirm prerequisites 3, 6 and 12; no competing CPU implementation was found among the inspected live source, branch refs and recorded sessions. Graft was unavailable in this environment.

The default-off implementation adds the optional CPU pool, derived slot policy, unit metadata, tolerant work kinds, protocol mode, memory-conjoined CPU selection and race rollback, light bypass with memory reservations, CPU-aware EASY projection, occupancy and existing-row shadow evidence. The implementation decision is sche-02-cpu-term-default-off. Root-task and final-check callers, width sharing, profiles, memory calibration and live settings remain unchanged.

Public-safe proof receipts: a normal frozen install completed in this lane; nine scoped scheduler, admission-unit, backfill, backpressure, pressure, memory-shadow, host-budget and compute-profile suites passed 309 tests on Node and 309 on Bun with one worker and no file parallelism. The eight new CPU cases exercise pool boundaries, unshared-plan classification, two-of-three slot eligibility, memory safety, multiple passed-head reservations, fairness and EASY, mixed-version decoding with cpu on, deterministic race rollback, shadow would-wait rows, real queued admission followed by slot release, off-mode field omission, missing or invalid pools and absent budget files. All resource values are synthetic and filesystem boundaries use the in-memory filesystem.

The required package-verify @beep/repo-cli --quick passed lint and source/test checking. Existing package-wide undeclared-environment advisories in unchanged Laws.command.ts and check-gate-flake.test.ts remain advisory; this slice changes neither their source nor a baseline or exception. The normal worker Yeet final-check is run on the committed content-final head; its exact-head receipt and result are retained with the handoff. No manual skip or full-monorepo heavy proof is used.

The separate dated SCHE-07 history receipt reports FAIL on undercharges and incomplete coverage. It was supplied by the orchestrator without additional collection in this lane. Slices 13 and 15 remain held; the CPU key remains off, with no activation, services, backfill change, live experiment, PR or merge in this lane.
