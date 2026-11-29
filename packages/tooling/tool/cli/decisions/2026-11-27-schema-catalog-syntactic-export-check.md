---
title: The schema catalog decides export status syntactically, not with ts-morph isExported()
date: 2026-11-27
reversal: Follow the reversal in the goals record below.
governs:
  - src/commands/Lint/SchemaCatalog.ts#isClassExported
  - src/commands/Lint/SchemaCatalog.ts#collectCatalogEntriesFromSourceFile
enforcedBy: []
---

Recorded in `goals/catalog-writer-incremental/decisions/2026-11-08-schema-catalog-reads-exports-syntactically-instead-of-through-the-type-checker.md`.
