---
title: The push guard lets two quoted texts past that cannot push
date: 2026-12-23
reversal: Refuse on mentionsPush alone in pushGuardOutput.
governs:
  - src/commands/Git/PushGuard.ts#isInlineScript
  - src/commands/Git/PushGuard.ts#aroundInertBody
enforcedBy:
  - test/git-push-guard.test.ts#text that pushes nothing
---

Narrows `2026-11-30-push-guard-fails-closed.md`, which still holds for everything else. Agents kept being refused commands that push nothing. Both exemptions cover only text the shell hands over unexpanded, in a command that runs nothing else:

- **Method calls.** `.push(` is no mention of `push` in a script that never mentions `git`, when a lone `node` or `bun` takes it single-quoted after `-e` or `-p`, or as a here-document with a quoted delimiter that ends the command. This file alone decides both forms. `2026-12-24-push-guard-proven-inert.md` adds only that the here-document must be the script's one input.
- **Prose.** The body of a here-document with a quoted delimiter is data when it ends the command, never mentions `git`, and feeds a lone `cat`, `tee` or `git commit`.

An exemption for `\1` to `\7` beside a command substitution was tried and dropped in review. `sed` can reverse a word through its groups, and a substitution in double quotes, behind a wrapper or piped to a shell can then run it. The guard does not read inside substitutions, so it cannot tell the two apart. Exempting `.push(` anywhere in a command failed the same way: `${x:1:4}` cuts `push` out of it.

A script that builds both words at run time stays uncaught, as before. The refusal points an agent whose command pushes nothing to the file tools.
