---
title: Coverage producer artifacts are validated four packages at a time
date: 2026-11-28
reversal: Change the `concurrency` of the per-package validation in collectCoverageProducerArtifacts (src/commands/Quality/internal/CoverageArtifacts.ts).
governs:
  - src/commands/Quality/internal/CoverageArtifacts.ts#collectCoverageProducerArtifacts
enforcedBy: []
---

Each package's producer artifacts (its maps plus one source and runtime discovery: a short runtime boot and a ts-morph pass) are validated independently, four packages at a time, one per core of the hosted 4-vCPU runner that runs Coverage Regression.

Rejected: two packages at a time.

Evidence: run 42554761567 validated 197 packages in 164 s at two at a time, the largest cost of the Coverage Regression job.
