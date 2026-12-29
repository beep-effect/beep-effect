---
title: The coverage comparator recounts tests and sources in a few warm processes
date: 2026-12-24
reversal: Give runCiCoverageComparison the packages of discoverCoveragePackages with no sourceCensus, which lists tests one command at a time and discovers sources during validation.
governs:
  - src/commands/Ci/CiCoverage.ts#recountCoveragePackages
  - src/commands/Quality/internal/CoverageCensus.ts#coverageCensusWidth
  - src/commands/Quality/internal/CoverageCensus.ts#runCoverageCensus
  - src/commands/Quality/internal/CoverageConfig.runtime.ts#inspectCoverageCensus
enforcedBy: []
---

Coverage Regression must recount for itself what the shards claim, but it started Vitest at least three times for each package to do so: once for the coverage list, once for the unit list, and once for each uploaded slice to rebuild the same source census. Most of each start is loading Vitest, not resolving the package.

The comparator now hands the canonical commands of all packages to a few processes. Each process loads Vitest once and resolves one command after another, tests and sources from the same boot. Before each command it enters that package, shows that command's argv and puts the environment back to what the process started with. Commands that run under another runtime, or with their own environment, go to another process.

What the comparator trusts does not change. The producers still list tests with `vitest list` and discover sources with one process per package, so on each hosted run two routes must agree: a different test file is a package assignment error and a different source is a stale census. A command the census cannot read, a missing answer, a failed process and a wrong runtime each fail the job.

The number of processes follows the host: one per core, because each is CPU-bound, and no more than one per 2 GiB of memory, because each holds one Vite server at a time next to the loaded Vitest. A cgroup limit on the process counts before installed memory. The hosted runner (4 vCPUs, 16 GB) gets four. A process takes at most 24 commands, so the slowest process cannot hold up the job for long and one failure names a short list of packages.

Rejected: comparing in several legs with one aggregate job. It adds at least three GitHub-hosted jobs to a full pull-request run that already asks for 65 to 69 of the 70 allowed (`2026-12-24-a-full-run-asks-for-at-most-seventy-hosted-jobs.md`), and each leg repeats about 75 s of setup. Rejected: reading the inventory or the source census from the uploaded artifacts, which would make the shards their own judge.

Evidence: job 159476730430 (215 packages, 217 invocations) spent 142 s on the test inventory, 161 s on validation and 0.4 s on the comparison, out of 390 s.
