---
title: The root import rewrite maps named imports only and refuses every other form
date: 2026-12-29
reversal: "Move rewriteLeafImports into a repo CLI codemod with the same refusal rules and tests, then delete test/helpers/LeafImportRewrite.ts and test/LeafImportRewrite.test.ts."
governs:
  - test/helpers/LeafImportRewrite.ts#rewriteLeafImports
  - test/helpers/LeafImportRewrite.ts#LEAF_EXPORTS
enforcedBy:
  - test/LeafImportRewrite.test.ts#refuses every root reference it cannot rewrite, reporting each line
  - test/LeafImportRewrite.test.ts#refuses unknown symbols, empty braces, members it cannot read and leaves already imported
  - test/LeafImportRewrite.test.ts#moves every member to its leaf once, and a second run changes nothing
  - test/PublicLeaves.test.ts#maps every runtime leaf export, and nothing else, in the import rewrite table
---

The rewrite turns `import { ... } from "@beep/github-commands"` into one named import per leaf, and keeps type modifiers, aliases, quotes and semicolons. Any other mention of the root specifier is refused with its line: namespace, default and side-effect imports, re-exports, `import()` and `require`.
Refusing is safer than guessing. A namespace import cannot be split by text alone, and a wrong guess compiles but imports from the wrong module.
A second run over rewritten text finds nothing, so the rewrite can be run again until no root import is left.
It lives with the package tests because the repo CLI is outside this change. `LEAF_EXPORTS` is checked against the manifest and the runtime exports of each leaf.
