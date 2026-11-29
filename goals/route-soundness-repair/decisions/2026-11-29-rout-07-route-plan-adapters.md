---
title: "ROUT-07 slice 2 migrates all three RoutePlan adapters"
date: 2026-11-29
kind: checkpoint
reversal: "Revert the three adapter commits together to restore the prior path rules, then replay the recorded corpus."
---

The change-profile, coverage and lint-policy adapters migrated in separate commits. The 8,321-head differential passed after each migration, preserving the verdict split and witness membership of all 65 admitted groups. The verification route classifier and lane footprints still supply the independent replay verdicts. The CI binary closure contains CiOperational.service.ts and both RoutePlanRegistry modules, so the operator hand-merges this PR and follows it with the CI binary pin PR.
