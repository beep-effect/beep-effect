---
title: lint schema-first --files narrows the full scan instead of running a second one
date: 2026-12-24
reversal: Drop the `files` option, selectNamedFiles and collectReferencesOutsideScope, and pass every discovered source path to scanSchemaFirstInventory.
governs:
  - src/commands/Lint/internal/SchemaFirstScan.ts#selectNamedFiles
  - src/commands/Lint/internal/SchemaFirstScan.ts#collectReferencesOutsideScope
enforcedBy:
  - test/schema-first-files.test.ts#agrees with the full run on whether a class is referenced elsewhere
---

The full scan took 4:54 on tbk-worker on 2026-12-24, beyond the two-minute limit agents have for one command. `--files` keeps the same detectors, inventory comparison and output, and limits both the scanned sources and the committed rows to the named files. Three files took 7.7 s and 0.9 GB; 76 files with committed rows took 26.5 s and 2.8 GB and gave the same verdict as the full scan.

One rule needs the rest of the repository: a plain-data class is a finding only when nothing refers to it by name. The scoped run searches the text of the other sources for the undecided class names and parses only the files that contain one.

The scoped run misses one case: a change that removes the last reference to a class declared in a file that was not named. Hosted Lint Policy still runs the full scan.

Rejected: skipping the plain-data rule in scoped runs, because a clean local result would then fail in CI. Also rejected: adding the scoped run to the worker `yeet final-check`, because the gate routing table admits a local gate only with a measured budget for the smallest worker, and none exists yet.
