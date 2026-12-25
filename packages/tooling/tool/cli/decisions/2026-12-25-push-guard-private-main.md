---
title: The push guard lets a plain push to main through in a checkout of beep-effect-private
date: 2026-12-25
reversal: Return the first refusal from pushGuardOutput without asking pushesToPrivateOnly.
governs:
  - src/commands/Git/PushGuard.ts#plainPushToMain
  - src/commands/Git/PushGuard.ts#pushesToPrivateOnly
enforcedBy:
  - test/git-push-guard.test.ts#a push to main of the private repository
---

Operator ruling, 2026-12-25: the private repository has no pull requests and its own guide says to push to `main`, so the guard stopped the one route its work has. Force pushes and the public `main` stay refused.

The exception holds only when the whole command is `git push origin main`, with `--no-verify`, `-q`, `-v` or `-u` and at most `cd <dir> &&` or `git -C <dir>` before it, and every address `origin` pushes to is `beep-effect-private`. Anything else in the command could change where the push goes after the guard has looked, so it gets the old refusal. A path with `..` is out as well, because the shell and the system resolve it differently behind a symbolic link. A relative path after `cd` must start with `./`, because `CDPATH` can send any other one elsewhere. The refusal also stays when a setting makes git push more than `main` or push it to another name (`push.followTags`, `push.recurseSubmodules`, `submodule.recurse`, `remote.origin.push`), unless it is `false`. An address or setting that cannot be read counts against the push.

Accepted limit: git gives the rewritten address (`url.<base>.insteadOf`) of the first push address only, so a rewrite that touches a later one is not seen.
