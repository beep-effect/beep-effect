---
title: The push guard fails closed on any construct it cannot read in a command that mentions push
date: 2026-11-30
reversal: Drop the unreadable and hidden refusals from pushGuardOutput, and restore the here-document body, command-substitution and line-continuation lexing that PR #3693 carried up to b065b3e021e (`git show b065b3e021e:packages/tooling/tool/cli/src/commands/Git/PushGuard.ts`).
governs:
  - src/commands/Git/PushGuard.ts#unreadable
  - src/commands/Git/PushGuard.ts#mentionsPush
  - src/commands/Git/PushGuard.ts#hides
  - src/commands/Git/PushGuard.ts#escapeCode
  - src/commands/Git/PushGuard.ts#abbreviates
  - src/commands/Git/PushGuard.ts#pushGuardOutput
enforcedBy:
  - test/git-push-guard.test.ts#failing closed
---

A command whose text mentions `push` is refused, without being parsed, when it holds a here-document or here-string, a command or process substitution, backticks, a backslash line continuation, `eval`, a shell run on a string (`sh -c`), an alias, or `xargs`. A simple command whose words hold `push` behind a program other than `git`, when that command also names `git` or its program is an expansion (`nice git push`, `ssh host git push`, `$GIT push`), is refused too. Before matching on `push`, the text loses its quotes, backslashes, `$`, brackets, separators and blanks, so `pu''sh` and `$(echo pu)sh` still count. The refusal names the construct and asks for the push as its own plain command. The parser reads only flat command lists.

Reason: operator ruling, 2026-11-30, relayed by the orchestrator on PR #3693. Seven review rounds each found another shell construct that hid a protected push from an exact parser: paired backslashes and split `$(` in here-document bodies, continued body lines, unquoted substitutions, and background lists. The open review threads grew from 21 to 41. An agent seldom needs a push inside any of these constructs, and a refusal costs one rewrite, so refusing all of them beats chasing each edge.

ANSI-C and locale quoting (`$'…'`, `$"…"`) count as unreadable too. So do an expansion the shell evaluates again (`${(e)x}`, `${~x}`, `${x@P}`) and a `(` inside an unquoted word, because a zsh glob qualifier (`*(e:'…':)`) runs its text, and a `{` joined to a word, which zsh reads as a group (`{git push}`). Since escape codes (`\x70`, `\u…`, octal) can spell `push` or `git` without either word appearing, an unreadable construct is also refused, with or without `push`, whenever the command holds one. A command that mentions `git` is read as well as one that mentions `push`, and a git subcommand or program built by an expansion (`git $verb`, `$G …`) is refused. Long push options are matched in any abbreviation Git accepts.

The hook's shell prefilter applies the same squeeze and matches on `push` or `git`, so `$GIT push` and `git ${V}sh` reach the guard.

Cost: commands such as `git commit -F - <<'EOF' … EOF && git push -u origin feat/x` are now refused, and the push has to run on its own.
