---
title: Gate judges CI lanes without adding separate required contexts
date: 2026-11-26
reversal: Restore the previous Gate dependencies and matching lane descriptors.
governs:
  - src/commands/Ci/CiLane.ts#CI_LANE_DESCRIPTORS
enforcedBy:
  - test/ci-lane.test.ts#matches captured workflow checks
---

Gate judges every Check lane except Secret Scanning and Security, which the ruleset requires separately. A required lane can therefore block a merge without a change to ruleset 10240248. The property and test matrices report their results directly to Gate because their summary jobs skip on success.
