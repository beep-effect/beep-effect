---
title: Docgen starts repo-cli first, in its own Turbo run beside the other packages
date: 2026-12-24
reversal: Return only the unsplit run from turboRunsForPackages.
governs:
  - src/commands/Docgen/internal/Local.ts#turboRunsForPackages
  - src/commands/Docgen/internal/Local.ts#runTurboDocgen
enforcedBy:
  - test/docgen.test.ts#starts repo-cli docgen in its own Turbo run beside every other package
  - test/docgen.test.ts#keeps one Turbo run when the concurrency is one
  - test/docgen.test.ts#splits a scoped run that reaches repo-cli and keeps its selection
---

Turbo queues packages by dependency depth and has no priority setting. `@beep/repo-cli`, the largest package, therefore started 442 seconds into a 711-second hosted run and was the last package to finish on a 16-vCPU runner.
Turbo now runs twice at once: once for repo-cli alone, once for the same selection without it. The two filters complement each other, so together they cover the original selection. Task names, inputs and hashes do not change, so both runs read and write the same cache entries.
The first run adds one package on top of the configured concurrency for as long as repo-cli takes. The packages that start with it are small ones. Before, repo-cli ran beside the other large ones, where memory use peaks.
The heavy workflow appends the summary of every Turbo run of its job, so the step summary shows both.
A failure in either run stops the other. A concurrency of one keeps a single run, because it promises one package at a time.
Rejected: taking one slot away from the other packages, which would leave that slot idle once repo-cli finishes. A simulation on the recorded package times made that lane slower than no split at all.
