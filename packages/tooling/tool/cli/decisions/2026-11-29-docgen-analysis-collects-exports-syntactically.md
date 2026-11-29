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

`analyzePackageDocumentation` reads each file's exports from its own top-level statements, then drops the file from the ts-morph Project. The `.d.ts` and `docgen.json` exclude filters run on the globbed paths, before any file is parsed.

Reason: `getExportedDeclarations()` asks the type checker for `getExportsOfModule`. That builds a Program over every file in the package plus everything those files import, and keeps it for the whole package. `docgen local` runs during `yeet final-check` and checks several packages at once, so a wide diff held several package programs at the same time. MEASUREMENTS_PLACEHOLDER

The analysis only ever used declarations in the file being analyzed, so the checker added no information:

- `export { x }`, `export default x` and keyword exports resolve to the file's own top-level declarations of that name. Value, type and namespace declarations merge into one group, as they do in a symbol.
- `export * from`, `export * as ns from` and `export { x } from` always resolve into another module, so the old same-file filter dropped them. A file that re-exports from itself is the only exception, and no configured package has one.
- A local name bound by an import points at another file and contributes nothing. That was also true before.
- `export =` contributes nothing. No configured package uses it.
- The static-member filter is gone: the syntactic collector never sees `fn.member = …` assignments.

Declaration order within a name no longer follows the binder's functions-first order. Output order is unchanged because `byIssueAscending` sorts on priority, file, line and name, and two declarations of one name never start on the same line.

Proof: `docgen analyze --json` over every configured package gives the same output before and after the change once timestamps are removed.

Rejected: keeping `getExportedDeclarations` and narrowing the Project's roots. The checker still loads each file's resolved imports, which is most of the memory.
