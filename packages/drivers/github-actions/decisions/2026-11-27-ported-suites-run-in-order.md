---
title: The package's tests run sequentially because the ported suites were written for one test at a time
date: 2026-11-27
reversal: Delete portedSuiteOrder from vitest.config.ts so the shared config's concurrent tests apply again, after checking that each ActionOutputs case reads only its own console transcript and runner files.
governs:
  - vitest.config.ts#portedSuiteOrder
enforcedBy: []
---

The ported suites were written for one test at a time: the `ActionOutputs` cases assert on whole captured console transcripts and on the exact bytes of a runner file. The package therefore runs its tests sequentially.

Rejected: per-file isolation alone, which separates files but not the concurrent tests inside one file.
