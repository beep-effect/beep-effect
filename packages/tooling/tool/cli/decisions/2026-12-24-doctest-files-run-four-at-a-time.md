---
title: repo-cli runs up to four doctest files at a time
date: 2026-12-24
reversal: Delete doctestFileWorkers from vitest.config.ts and set `fileParallelism` to false in doctest mode.
governs:
  - vitest.config.ts#doctestFileWorkers
enforcedBy: []
---

Doctest files ran one at a time because the package once ran every test file that way: its tests mock modules, stub globals and change the working directory. The unit tests and the property sweep have since moved to parallel files, and the doctests were left behind without a reason of their own.

The doctest examples do none of that. All marked examples were read on 2026-12-24. They build constants, schemas and effects that never run. Two run an effect, one a pure parser and one over the in-memory Git layer. None writes a file, sets a variable, opens a port or changes the working directory, and `isolate: true` still gives each file its own process.

Four workers need about 6.4 GB, by the 1.6 GB per worker measured for the unit tests, and a runner with 4 cores gets three. An example that needs process-wide state must set and restore it in its own file, as before.

Rejected: the unit ceiling of eight, because the other packages' doctests run at the same time on the same host.
