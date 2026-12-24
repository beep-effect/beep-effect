---
title: lint schema-first --files narrows the full scan instead of running a second one
date: 2026-12-24
reversal: Drop the `files` option, selectNamedFiles, semanticChunkRoots and collectReferencesOutsideScope, and pass every discovered source path to scanSchemaFirstInventory in chunks of semanticChunkRootBudget.
governs:
  - src/commands/Lint/internal/SchemaFirstScan.ts#selectNamedFiles
  - src/commands/Lint/internal/SchemaFirstScan.ts#semanticChunkRoots
  - src/commands/Lint/internal/SchemaFirstScan.ts#collectReferencesOutsideScope
enforcedBy:
  - test/schema-first-files.test.ts#agrees with the full run on whether a class is referenced elsewhere
  - test/schema-first-files.test.ts#types a named file with the ambient modules the full run loads, without reporting on them
---

The full scan took 4:54 on tbk-worker on 2026-12-24, beyond the two-minute limit agents have for one command. `--files` keeps the same detectors, inventory comparison and output, and limits both the scanned sources and the committed rows to the named files. Three files took 7.7 s and 0.9 GB. Twenty files of one package took 17 to 46 s and 1.9 GB, depending on what else the host ran. 76 files with committed rows, spread over the repository, took 116 s and 1.8 GB on a busy host and gave the same verdict as the full scan.

One rule needs the rest of the repository: a plain-data class is a finding only when nothing refers to it by name. The scoped run searches the text of the other sources for the undecided class names and parses only the files that contain one.

A named file can also take types from an ambient `declare module` that nothing imports by path. The scoped run therefore splits the repository into the same chunks as the full scan, keeps the chunks that hold a named file, and loads the `.d.ts` files of those chunks beside it. Loading every `.d.ts` in the repository instead would give a file types that its chunk of the full scan does not have. The `.d.ts` files get no findings, as in the full scan.

The scoped run can differ from the full scan in two known cases. A change that removes the last reference to a class declared in a file that was not named goes unreported. A `declare global` in an unnamed `.ts` file is not loaded, so a finding that depends on its types can differ in either direction; this follows from the code and has not been reproduced. Hosted Lint Policy still runs the full scan.

A path that is a directory, or that does not exist and has no committed rows, fails the run, because skipping it would report a mistyped path as clean. An existing file outside the scan scope is skipped by name.

Rejected: one program for all named files. It took 45 s for the same 76 files under the same load, against 116 s, but it shows a file the ambient modules of other chunks, so it could pass a file that the full scan fails. Files of one package mostly share a chunk and pay nothing for the split. Also rejected: skipping the plain-data rule in scoped runs, because a clean local result would then fail in CI. Also rejected: adding the scoped run to the worker `yeet final-check`, because the gate routing table admits a local gate only with a measured budget for the smallest worker, and none exists yet.
