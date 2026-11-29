---
title: The schema catalog parses one file at a time and resolves identifiers within that file
date: 2026-11-29
reversal: Restore identifier.getSymbol()?.getDeclarations() in initializerFromIdentifier; in collectCatalogEntriesFromPaths, add every matched path to the project before the exclusion check and drop the project.removeSourceFile(sourceFile) call so all files stay loaded until collection ends.
governs:
  - src/commands/Lint/SchemaCatalog.ts#initializerFromIdentifier
  - src/commands/Lint/SchemaCatalog.ts#collectCatalogEntriesFromPaths
enforcedBy:
  - test/schema-catalog.test.ts#classifies identifier aliases and pipe receivers through same-file declarations only
---

A full `beep lint schema-catalog` peaked at 17.1 GB RSS and 2:00, the largest process in `yeet final-check`. It added all 15,891 globbed files (5,614 `.d.ts`) to one ts-morph project before its exclusion check, and the first `identifier.getSymbol()` built a type-checker program over all of them plus their imports.

That lookup only ever yielded an initializer for a variable declared in the same file; an imported identifier resolves to an `ImportSpecifier` and was discarded. A top-level `getVariableDeclaration(name)` on the identifier's own source file returns the same initializer without a checker, so each file is now parsed after the exclusion check and removed once read.

Full-repo measurement: 1.35 GB peak RSS and 0:40 under higher host load; the check still prints `is current` with the same 12,255 entries in 199 shards, and the alias test passes against both lookups. This supersedes the 2026-11-08 `goals/catalog-writer-incremental` finding that the same-file lookup made no difference, which came from a five-file scoped run whose checker program was small.
