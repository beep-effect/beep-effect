---
title: beep push is a small copy of the one in inventory-import
date: 2026-12-25
reversal: Revert the introduction of this command.
governs:
  - src/commands/Pr/Push.command.ts#pushCommand
  - src/commands/Pr/Checkout.ts#originUrl
enforcedBy:
  - test/pr-push.test.ts#sends one unforced ref and prints what origin shows when $when
  - test/pr-import-boundary.test.ts#reaches only PR modules, GitHub support and the private CLI identity
---

`beep push` follows inventory-import at commit `e52d106bdf8ddfdba013a3866d8d84a84bf48313`. From its folder `packages/tooling/tool/cli/src/commands/Pr/` these files were rewritten for this repository:

- `Push.command.ts` and `Push.rules.ts` became `Push.command.ts` and `Checkout.ts`.
- The URL pattern in `Push.schema.ts` became the one in `Checkout.ts`.

Git runs through the `@beep/git` driver, so the original's own git modules are not needed. The command never forces and has no way to skip the pre-push hook. It refuses `push.followTags` instead of overriding it, and git itself refuses a branch that is ahead on origin, so the original's check before the push is left out.

Rejected: the original's push hook and its `CheckedOut.service.ts`. The hook lets a command run when it cannot read it, while the guard in `src/commands/Git` refuses, so that guard stays unchanged.

The PR commands share GitHub support and the private CLI identity module.
The import boundary test follows both dependencies and rejects runtime
imports of the identity registry or barrel.
