---
title: Freeze the restore runner with Effect handling exit codes
date: 2026-12-29
reversal: Restore the previous runner and record a new freeze before writing another manifest.
governs:
  - src/CorpusRestore.main.ts#corpusRestoreMain
enforcedBy:
  - test/corpus-restore-launcher.test.ts#the main effect ends with the refusal's own exit code
---

The command runs directly on Effect so restore can drop its CLI runtime dependency.
This changes the frozen source. Recovery stays paused. No manifest is written now.
For each of ordinals 7 through 9, use the merged commit, its launcher digest and the
installed engine versions when that run is about to start. Keep the one-attempt limit.
The launcher still refuses a difference in corpus-restore or libpff with exit 71.
Preserve existing manifests, sealed ledgers, outputs and limits. Ordinal 5 stays closed.
