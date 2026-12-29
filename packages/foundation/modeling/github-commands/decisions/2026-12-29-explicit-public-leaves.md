---
title: The package has one entry point per module and no root entry point
date: 2026-12-29
reversal: "Restore `src/index.ts` re-exporting both modules, add `.` and `./*` to `exports` and `publishConfig.exports`, run `bun run config-sync`, and drop the root assertions from test/PublicLeaves.test.ts. Callers may keep their leaf imports."
governs:
  - src/CommandNeutralizer.ts#CommandNeutralizer
  - src/WorkflowCommand.ts#AnnotationProperties
  - src/WorkflowCommand.ts#WorkflowCommand
enforcedBy:
  - test/PublicLeaves.test.ts#declares the two leaves and closes the root, the wildcard and internal/*
  - test/PublicLeaves.test.ts#maps every runtime leaf export, and nothing else, in the import rewrite table
  - test/PublicLeaves.test.ts#fails to load the obsolete root and every internal path at runtime
  - test/PublicLeaves.test.ts#rejects the obsolete root and internal specifiers in a type-checked consumer
---

`@beep/github-commands/CommandNeutralizer` and `@beep/github-commands/WorkflowCommand` are the only entry points. The manifest has no `.` and no `./*`, and `./internal/*` is null in both export maps.
A root barrel let a caller of the neutralizer load the schema module and its identity code as well. With one leaf per module, an import names the module it uses, and the import graph shows it.
The root stays closed in three places: the export maps, a runtime import and a type-checked consumer fixture. A new module needs its own export entry and its own row in `LEAF_EXPORTS`.
Rejected: keeping `.` as a deprecated alias. The package is private, and every caller in the repository moved in the same change.
