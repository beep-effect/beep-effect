---
title: The push guard lets three texts past that cannot push
date: 2026-12-23
reversal: Restore the single `[0-7]` octal class in escapeCode, and refuse on mentionsPush alone in pushGuardOutput.
governs:
  - src/commands/Git/PushGuard.ts#escapeCode
  - src/commands/Git/PushGuard.ts#namesPush
  - src/commands/Git/PushGuard.ts#spellsText
  - src/commands/Git/PushGuard.ts#aroundDataBody
enforcedBy:
  - test/git-push-guard.test.ts#text that pushes nothing
---

Narrows `2026-11-30-push-guard-fails-closed.md`, which still holds for everything else. Agents kept being refused commands that push nothing. Each exemption is a positive rule about the text, not a guess about intent:

- **Method calls.** `.push(` is no mention of `push` when the command never mentions `git`. Any other `push` in it still counts.
- **Backreferences.** `\1` to `\7` alone encodes a control character. It is exempt only beside command substitutions, and only when no program or git subcommand is an expansion, because `sed` can build a word from its groups.
- **Prose.** The body of a here-document is data when its delimiter is quoted, it ends the command, it never mentions `git`, and it feeds a lone `cat`, `tee` or `git commit`. Bash expands nothing in such a body and nothing in the same call runs it.

"Not followed by another octal digit" was not enough on its own for the second rule. The shell joins `'\1''60'`, `"\1$x"`, `\\1{60,61}` and a continued line into `\160`, which is `p`, so a digit followed by a quote that does not end the word, an expansion, a brace, a comma, a `%` or a closing parenthesis still counts as an escape. A lone `\0` stays refused as well: bash drops the NUL, so `$(printf 'pu\0sh')` is `push`. Two-digit escapes stay refused because `\55` is `-` and `\40` is a space.

Still refused, with a message that points to the file tools: a script fed to `node`, `bun` or `bash` that mentions both `push` and `git`, prose that mentions `git`, an unquoted delimiter, and a here-document followed by another command.
