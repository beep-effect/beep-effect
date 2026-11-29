---
title: The syntactic ts-morph laws parse one file at a time and release it
date: 2026-11-29
reversal: Load every globbed path into the project before the exclusion check (createRepoTsMorphProject with the source globs in runNoNativeRuntimeRules, addSourceFilesAtPaths plus one project.save() in runTerseEffectRules), drop the removeSourceFile calls in IdentityRegistry and PackageTestImports, and drop loadTsconfigFiles from runLawScan.
governs:
  - src/commands/Laws/NoNativeRuntime.ts#runNoNativeRuntimeRules
  - src/commands/Laws/TerseEffect.ts#runTerseEffectRules
  - src/commands/Laws/TerseEffect.ts#projectOrderedSourcePaths
  - src/commands/Laws/internal/LawScan.ts#withReleasedSourceFile
  - src/commands/Laws/internal/LawScan.ts#runLawScan
  - src/commands/Lint/IdentityRegistry.ts#collectLocalRootComposerUses
  - src/commands/Lint/PackageTestImports.ts#collectModuleSpecifierUses
enforcedBy:
  - test/law-scan-release.test.ts#releases the file when the visitor fails
  - test/terse-effect.test.ts#lists files in the directory-depth order of a project that loads every match at once
  - test/terse-effect.test.ts#reports overloads exported through a local export clause beside an unresolvable import
---

These gates read syntax only, but each kept every parsed tree alive for the whole run, and the native-runtime and terse-effect laws parsed `node_modules`, `dist` and test files before their exclusion check. Run without a shared `LawScanProject`, they now glob, filter, and parse one file at a time through `withReleasedSourceFile`. Scoped `runLawScan` calls no longer load the root tsconfig's ~11,000 includes (mostly test files), which the explicit path filter discarded anyway.

Terse-effect prints files in ts-morph's directory-depth order, which depends on which directories the full glob registered and in what order. `projectOrderedSourcePaths` registers the same directories and an empty placeholder per scanned file, reads the order, and removes the placeholders before any real parse, so the listing stays byte-identical. Its dual-overload check calls `isExported()`, which needs the type checker for a function without an `export` keyword. With one file in the project, that checker would follow every import again for each file, so the project sets `noResolve`. The answer comes from the file's own export table and does not change. `--write` saves each changed file before it is released.

Peak RSS on 2026-11-29, measured with `/usr/bin/time -v` on the full scope (host load 70-120): `laws native-runtime --check` 9.3 GB to 1.6 GB; `lint:native-runtime:roots` 4.0 GB to 0.57 GB; `laws terse-effect --check` 16.5 GB / 1:08 to 0.82 GB / 0:24, and `--write` 17.9 GB / 1:50 to 0.86 GB / 0:33; `lint identity-registry` 2.2 GB to 0.91 GB; `lint package-test-imports` 3.9 GB to 0.83 GB; a 20-file `laws effect-fn --include` 2.0 GB to 0.37 GB. Every check output, and the whole-repo terse-effect `--write` patch, matched the old run byte for byte.
