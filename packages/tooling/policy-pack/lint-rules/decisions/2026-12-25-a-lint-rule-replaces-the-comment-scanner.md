---
title: A lint rule replaces the home-made comment scanner
date: 2026-12-25
reversal: Revert 69ec29bc8d4 (#3958); it restores `laws comments`, its strip tool, its pending list, its tests and its Turbo tasks.
governs:
  - src/rules/no-comments.ts#findingOf
enforcedBy:
  - "test/oxlint-rules.test.ts#enforces the comment rule outside generated files and agent configuration"
  - "test/oxlint-rules.test.ts#refuses a prose comment and a blanket disable in source, tests, scripts and tools"
---

Benjamin ruled on 2026-12-25 that standard lint rules replace the home-made style checkers, and accepted that new comments are no longer refused in the packages that are not cleaned yet.

`beep/no-comments` refuses a prose comment, JSDoc on a declaration that is not exported, a directive that switches the rule off, and a suppression that is not allowed, such as `@ts-ignore`. `lint:oxlint` runs it in Repo Sanity, a required check. `lint:decisions` refuses a `// decision:` line that names no decision file.

The migration originally allowed warnings in 46 package paths and two root files. That list is retired. The configuration test now rejects any new warning override and pins the exclusions for generated code and agent configuration.

Rejected: a count of comments per package, because that count was the pending list the scanner needed.
