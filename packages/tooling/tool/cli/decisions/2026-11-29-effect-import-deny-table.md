---
title: One oxlint table bans the third-party packages that an installed Effect module replaces
date: 2026-11-29
reversal: Delete a row from `paths` or `patterns` in oxlint.config.ts to allow that package again.
governs:
  - test/effect-import-deny-table.test.ts#readConfig
enforcedBy:
  - test/effect-import-deny-table.test.ts#names an installed Effect module, and only real @beep homes, in every message
  - test/effect-import-deny-table.test.ts#applies the root import restrictions without package exceptions
---

`no-restricted-imports` in `oxlint.config.ts` bans 43 packages. Each message names the Effect module to use instead, and the `@beep/*` package where the repo chose one. Common subpath imports are banned through patterns.

oxlint replaces a rule's options in an override instead of merging them. So every override is built from the same shared table, and the test fails when one of them drops a row. No package has an exception.

`yaml` and `jsonc-parser` are not banned (amended 2026-12-25), because Effect cannot edit a file in place.

Reason: a package ban is exact where a name or syntax hint guesses. Rejected: directives at each import, which spread the list over dozens of files, and a ban without messages, which does not say what to use.

On 2026-12-29 the table moved from Biome to oxlint, and the last exception went with the glob package.
