---
title: The CLI's property sweep shares Vitest workers as the unit lane does and starts its slowest suites first
date: 2026-12-24
reversal: Merge one isolated config when fcDeepSweepActive is set in vitest.config.ts, use MeasuredSequencer in every mode, and delete this file and its pointers.
governs:
  - vitest.config.ts#SweepSequencer
  - vitest.config.ts#isolatedSweepSuites
  - vitest.config.ts#sharedSweepSuites
enforcedBy:
  - test/vitest-isolation-census.test.ts#keeps exactly the state-leaking suites in the isolated project
---
Under a deep sweep the CLI ran every file in a fresh worker. In five hosted pull-request jobs of 2026-12-24 that cost 3.4 to 6.5 seconds per file for imports and transforms, so 125 files spent two to three times as long loading the CLI as running properties. The unit lane runs the same files in shared workers for about 1.6 seconds each, coverage included.

The sweep now uses the unit lane's two projects: `shared` reuses its workers, and `isolated` keeps one fresh worker per file for the suites the isolation census lists and for the whole-repository scans. No file, property or run count changes.

Both projects inherit the sweep's exact file list from the root config, and Vitest adds a project's `include` to the inherited one, so each project names the other's files in `exclude`. Doctest mode keeps its single serial project; splitting it would collect `src/**` twice.

Vitest starts large files first when it has no timings, and hosted runners have none. The three slowest suites are small files that spend their time in child processes or in one property, so they started last and left two workers idle. They now start first, in the sweep only.

Rejected: a third and fourth CLI slice with fresh workers, which spends two more hosted jobs on loading the same modules. Rejected: capping the slow suites' runs below the lane's floor, which weakens the check.
