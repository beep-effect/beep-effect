---
title: The schema catalog decides export status syntactically, not with ts-morph isExported()
date: 2026-11-27
reversal: Replace isClassExported and the statement hasExportKeyword() check with ts-morph's isExported().
governs:
  - src/commands/Lint/SchemaCatalog.ts#isClassExported
  - src/commands/Lint/SchemaCatalog.ts#collectCatalogEntriesFromSourceFile
enforcedBy: []
---

A class counts as exported when it has the export keyword, a local `export { Name }` or `export { Name as Alias }`, or `export default Name`; a variable statement counts when it has the export keyword. That is what isExported() answers for these shapes.
Rejected: ts-morph's checker-backed isExported(). On a class it loads every imported module into the program, which dominated a scoped run's memory; on a statement it reduces to the export keyword but still builds the type checker first.
