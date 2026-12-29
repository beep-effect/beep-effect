---
title: Coverage producer artifacts are validated four slices at a time
date: 2026-11-28
reversal: Change COVERAGE_VALIDATION_WIDTH, which bounds collectCoverageProducerArtifacts (src/commands/Quality/internal/CoverageArtifacts.ts).
governs:
  - src/commands/Quality/internal/CoverageArtifacts.ts#COVERAGE_VALIDATION_WIDTH
  - src/commands/Quality/internal/CoverageArtifacts.ts#collectCoverageProducerArtifacts
enforcedBy: []
---

Each uploaded slice (one shard of one package: its digests, maps and source identities) is validated independently, four slices at a time, one per core of the hosted 4-vCPU runner that runs Coverage Regression. The four are shared by all packages, so the nine slices of one package no longer wait for each other while cores are idle, and a second package never adds a fifth.

The slices of one package share its configured sources, their hashes and their zero-unit witnesses, which are read once. Each slice is still compared with them on its own.

Rejected: two packages at a time; one slice at a time within a package, which keeps its later slices waiting while cores are idle.

Evidence: run 42554761567 validated 197 packages in 164 s at two at a time, the largest cost of the Coverage Regression job.
