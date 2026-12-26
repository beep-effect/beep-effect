---
title: A lint rule replaces the home-made comment scanner
date: 2026-12-25
reversal: Revert 69ec29bc8d4 (#3958); it restores `laws comments`, its strip tool, its pending list, its tests and its Turbo tasks.
governs:
  - src/rules/no-comments.ts#findingOf
enforcedBy:
  - "test/oxlint-rules.test.ts#relaxes the comment rule for no path beyond those that still hold old comments"
  - "test/oxlint-rules.test.ts#refuses a prose comment and a blanket disable in source, tests, scripts and tools"
---

Benjamin ruled on 2026-12-25 that standard lint rules replace the home-made style checkers, and accepted that new comments are no longer refused in the packages that are not cleaned yet.

`beep/no-comments` refuses a prose comment, JSDoc on a declaration that is not exported, a directive that switches the rule off, and a suppression that is not allowed, such as `@ts-ignore`. `lint:oxlint` runs it in Repo Sanity, a required check. `lint:decisions` refuses a `// decision:` line that names no decision file.

No tool refuses any more: a new comment in the 46 package paths and two root files of the `.oxlintrc.json` override, which still hold old ones, because the rule only warns there and `lint:oxlint` hides warnings; and a new comment in a script below `.claude`, which oxlint does not read. The list of 48 can only shrink: a test refuses any other path.

Rejected: a count of comments per package, because that count was the pending list the scanner needed.
