---
title: "Slice 13a review corrects zero-slot admission and publication artifacts"
date: 2026-12-21
kind: checkpoint
lane: "feat/sche-cpu-13a-20261221-worker"
reversal: "Keep cpu off; revert the review correction together with its owned catalog entries if removing the CPU term."
---

Independent review of 383cd518f8 found that an overfull CPU pool incorrectly blocked zero-slot work. Selection, EASY projection, deterministic prefix checks, promotion rollback and the shadow verdict now charge only positive-slot requests. Memory limits, passed-head memory reservations, fairness order, class caps and checkout exclusion still apply. The synthetic regression uses three legacy full-proof holders against two CPU slots and verifies zero-slot quality-task, publish, review-fix and Cache work in on and shadow modes. Positive-slot work still waits. A second controlled boundary shrinks the pool between selection and promotion, proves rollback before use and resumes after capacity is restored.

The official scoped schema-catalog check found drift, and the policy-fingerprint check rejected a shell-to-command dependency. Shared host-budget schemas now live in MemoryStats.schemas.ts, with the existing Quality API re-exported. Fingerprint verification is current without changing generated task seals or any cache baseline. Supported narrowed writers changed only the canonical repo-cli schema shard (three CPU entries and the relocated budget entry) and instrumentation shard (the CPU protocol setter span); scoped checks are current, with no unrelated artifact or architecture-document drift.

Nine serial suites pass 310 tests under pinned Node 22.23.4 with V8 and 310 on Bun. The last fixture edit was additionally rerun as nine passing CPU tests on each runtime; its blob is retained in the private proof bundle for comparison with the commit. Scoped V8 hits 77 of 77 added scheduler statements and 67 of 67 added branch outcomes, with 99.15 percent full-file scheduler line coverage. This diagnostic does not replace the hosted package coverage gate or update its baseline. Pressure stamps, unit variants, legacy metadata fallback, zero-slot reservations and real promotion rollback are exercised. The race fixture uses observed retry state and bounded TestClock steps rather than an increased timeout.

Targeted Effect Vitest has zero findings, comment law has zero findings, and package laws have zero blocking findings; the existing terse-effect advisories remain unchanged. Required package quick verification and a fresh exact-head normal worker final-check precede the single authorized nonforce branch update. That update is conditional on the remote still naming 383cd518f82e065c14948f79965e395c93ae43f3. No PR, deployment, machine setting or activation is performed. The separate memory census remains FAIL and holds slices 13 and 15.
