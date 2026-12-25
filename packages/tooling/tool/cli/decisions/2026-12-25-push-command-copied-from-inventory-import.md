---
title: beep push is a small copy of the one in inventory-import
date: 2026-12-25
reversal: Delete src/commands/Pr and its registration, and push through beep yeet publish.
governs:
  - src/commands/Pr/Push.command.ts#pushCommand
  - src/commands/Pr/Checkout.ts#originUrl
enforcedBy:
  - test/pr-push.test.ts#sends one unforced ref and prints what origin shows when $when
  - test/pr-import-boundary.test.ts#reaches no module of the CLI outside itself, so none of Ci, Quality, Worktree, Goals and Yeet
---

`beep push` follows inventory-import at commit `e52d106bdf8ddfdba013a3866d8d84a84bf48313`. From its folder `packages/tooling/tool/cli/src/commands/Pr/` these files were rewritten for this repository:

- `Push.command.ts`, `Push.rules.ts` and `Push.schema.ts` became `Push.command.ts`.
- `CheckedOut.service.ts` became `Checkout.ts`.

Git runs through the `@beep/git` driver, so the original's own git modules are not needed. The command never forces and has no way to skip the pre-push hook. It refuses `push.followTags` instead of overriding it.

Rejected: the original's push hook. It lets a command run when it cannot read it, while the guard in `src/commands/Git` refuses, so that guard stays unchanged.
