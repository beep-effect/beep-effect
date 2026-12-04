---
title: "Window 6 denied on all required waits; measure main merge pacing in window 7"
date: 2026-12-04
kind: checkpoint
lane: "docs/ci-lane-economics-window-6-census"
reversal: "Record a superseding checkpoint with the new lever and UTC bounds."
---

Window 6 denied P3. All 15 required waits breached, from Commitlint at 23m25s to Docgen at 52m38s. Every duration passed, shard pickup p95 was 4m58s across 11,056 observations, and peak load reached nine CI-active branches. The full context list and event segments are in research/admission-week-6-p95.md.

The next lever is pacing main merges against completion of the preceding main Check. Main pushes breached on all 15 contexts while PR waits breached only on Check, Docgen and Doctest. Measure the existing proof-preserving merge practice and report push and PR waits separately. Keep the heavy cap at five. Window 7 starts 2026-12-04T01:40:00Z and ends 2026-12-11T01:40:00Z, subject to the SPEC restart rule for ruleset, job-graph or runner-allocation changes. Record actual branch load at census.
