---
title: Docgen metadata analysis collects each file's exports syntactically, one file at a time
date: 2026-11-29
reversal: Restore `sourceFile.getExportedDeclarations()` in analyzeSourceFile, filtered to declarations in the same file and not static member assignments, and add every globbed source file to one Project before analysis.
governs:
  - src/commands/Docgen/internal/JsDocAnalysis.ts#collectExportedDeclarations
  - src/commands/Docgen/internal/JsDocAnalysis.ts#getSourceFilePaths
  - src/commands/Docgen/internal/JsDocAnalysis.ts#analyzePackageDocumentation
enforcedBy: []
---

`analyzePackageDocumentation` reads each file's exports from its own top-level statements, then drops the file from the ts-morph Project. The `.d.ts` and `docgen.json` exclude filters run on the globbed paths before any file is parsed.

Reason: `getExportedDeclarations()` asks the checker for `getExportsOfModule`, which builds and keeps a Program over the whole package and its imports, and `docgen local` in `yeet final-check` holds several at once. `docgen analyze --json` over all 197 configured packages (concurrency 4, `nice -n 19`): peak RSS 36.6 GB to 16.8 GB, wall time 1:49:41 to 1:33:53.

The checker added nothing, because only same-file declarations were used. `export { x }`, `export default x` and keyword exports resolve to the file's top-level declarations of that name, with value, type and namespace merged. Re-exports (`export * from`, `export * as ns from`, `export { x } from`) resolve into another module, and the old filter already dropped them; no package re-exports from itself. ES import bindings contribute nothing. An `import X = …` is a local declaration either way. A string-literal alias is keyed by its literal text, as the tag and category indexes are. `export =` contributes nothing, and no package uses it. The static-member filter is gone, because `fn.member = …` assignments are never collected.

Order within a name no longer follows the binder's functions-first order. Output is unchanged, because `byIssueAscending` sorts on priority, file, line and name, and no two declarations of one name start on the same line.

Proof: with timestamps removed, the output is byte-identical for all 197 packages. 196 were compared run to run, and `@beep/repo-cli` was compared at main against this branch, where the analyzer is its only source change. That package's peak RSS fell from 20.2 GB to 14.0 GB.

Rejected: keeping `getExportedDeclarations` and narrowing the Project's roots. The checker would still load each file's resolved imports, which is most of the memory.
