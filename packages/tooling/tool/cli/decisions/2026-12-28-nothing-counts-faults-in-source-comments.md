---
title: Nothing counts faults in source comments any more
date: 2026-12-28
reversal: "Restore `JSDocDocumentationInventory.ts`, `JSDocRatchet.ts`, the `jsdoc-ratchet` job and its `Gate` row from the parent of the commit that adds this file, then write a new baseline."
governs:
  - src/commands/Quality/Quality.command.ts#retiredTags
enforcedBy:
  - "test/quality-tasks.test.ts#refuses the retired @module, @example and @remarks tags in a package source, and leaves test fixtures alone"
---

Benjamin ruled on 2026-12-25, as part of the great-deletion campaign, that the count of faults in source comments ends. It changes the earlier ruling that every documentation check stays before the merge. The job `JSDoc Ratchet`, its scan, its baseline and its row in `Gate` are deleted together, and with them `beep topo-sort`, whose order only the scan read.

Every example without `skip-type-checking` is still type-checked, and Doctest still runs each one marked `import.meta.vitest`. The oxlint rule `beep/no-comments` still refuses free comments. `beep quality jsdoc-module-tags` now also refuses `@example` and `@remarks` in every `src/` file of `apps/` and `packages/`, because `doctest mark` names an example by its titled section, so one under a tag can never be marked to run.

Nothing refuses these any more, apart from missing descriptions in this package while Docgen still runs, so a reviewer has to see them:

- an export without a comment, an Example, `@category` or `@since`;
- sections in the wrong order, a loose code block, or an Example without a unique title;
- a lead that repeats the annotation, the name or a stock phrase;
- a `@see` without a purpose, and `@param` or `@returns` that only repeat the type.
