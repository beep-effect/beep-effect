---
title: No interface pages are generated any more
date: 2026-12-28
reversal: "Restore `packages/tooling/tool/docgen`, the `docgen.json` files, the Docgen commands and the `docgen` jobs in `heavy.yml` from the parent of the commit that adds this file."
governs:
  - src/commands/Docgen/Docgen.command.ts#docgenCommand
enforcedBy:
  - "test/doctest-types.test.ts#names the line of an example that does not compile and leaves a sound one alone"
---

Benjamin ruled on 2026-12-25, as part of the great-deletion campaign, that the generated interface pages end. No site published them. The generator, its three jobs, its settings files and `beep docgen quality` are deleted together. `beep docgen` keeps only `doctest`.

The examples stay under check before each merge, in the Doctest lane: `beep docgen doctest types` type-checks every one, and each one marked `import.meta.vitest` runs.

Nothing refuses these any more: an export without `@since`, and in this package an export without a description.
