---
title: The nightly property sweep runs as nineteen slices under one verdict
date: 2026-12-24
reversal: Make property-laws-nightly.yml one job that runs beep ci lane property without --sweep-slice, then delete PropertySweepSlice, its planner, this file and its pointers.
governs:
  - src/commands/Ci/CiPropertySweepPlan.ts#PropertySweepSlice
enforcedBy:
  - test/property-sweep-live-checkout.test.ts#gives every nightly slice a package to run and every package a slice
  - test/property-sweep-live-checkout.test.ts#lets the seed of a deep slice win over a pinned one, so the four slices draw different runs
  - test/property-sweep-live-checkout.test.ts#runs one nightly job per slice, and one verdict over all of them that alone files the issue
---
As one job the sweep took 26 to 42 minutes over the ten nights before this change. Every hosted job must finish in under five minutes, so the sweep is split three ways.

- `cli-1` to `cli-3` are Vitest shards of `@beep/repo-cli`, whose cost is many files.
- `deep-1` to `deep-4` run `@beep/annotation`, `@beep/markdown` and `@beep/rdf`. One property in each of them outlasts a job at 1,000 runs, so no split by file helps. Each slice does a quarter of the runs, rounded up, from its own seed. The seeds are spaced evenly over the 32-bit range, so the four slices together do at least 1,000 different runs of each property. A property there that pins a seed writes it before `...fcRuns(n)`, where the slice's seed replaces it.
- `rest-1` to `rest-12` share out every other package, weighted by its number of property files. Twelve is sized for a slow night on which a failing package is also shrinking its counterexample.

The packages of a slice are computed from the checkout. A new package joins a `rest` slice with no edit, and planning fails if a package split by name leaves the sweep or a slice would run nothing. The aggregate job is red unless every slice succeeded, and only that job files the tracking issue.

Rejected: a table of packages in the workflow, because a package missing from it would silently go unswept. Rejected: fewer runs per property, which weakens the check. Rejected: splitting by package alone, because the three deep packages would still exceed the limit.
