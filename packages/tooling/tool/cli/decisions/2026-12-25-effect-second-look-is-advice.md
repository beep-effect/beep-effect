---
title: One fresh sub-agent takes a second look at finished Effect code before the commit, as advice only
date: 2026-12-25
reversal: Remove the sentence under "Stage the reviewed files explicitly" in .claude/skills/yeet/SKILL.md, and the review, try, answer and changes subcommands with it, if the record shows that authors skip the step or that the wait is too long for what it finds.
governs:
  - src/commands/EffectIdioms/EffectReview.service.ts#EffectReview
  - src/commands/EffectIdioms/EffectReview.extract.ts#readEffectChange
  - src/commands/EffectIdioms/EffectReview.render.ts#renderEffectReview
  - src/commands/EffectIdioms/EffectChanges.extract.ts#renderEffectChanges
enforcedBy:
  - test/effect-review.test.ts#keeps a correct suggestion and drops a planted wrong export, whatever the file already had
  - test/effect-review.test.ts#still gives the outcome and takes the answer when the record cannot be written
  - test/effect-review.test.ts#removes its copy when the type check breaks and when it is interrupted
  - test/effect-review.test.ts#records runs, suggestions and answers without a home path, user name or session id
  - test/effect-changes.test.ts#agrees with the installed effect and fails on a planted name, module or release
---

An author who has staged ten or more added lines of TypeScript code starts one sub-agent with no history. Its whole task is to run `bun run beep effect-idioms review` and do what that prints: read the change against one page and the recent changes of the Effect modules it uses, and try each suggestion with `effect-idioms try` on a copy of the file. The author reads what survives, takes or leaves each suggestion, records that with `effect-idioms answer`, and commits. The step went live on 25 December 2026.

- **Advice only, and before the commit.** No hook, law or CI step runs it, and nothing it prints stops an edit or a commit. `try` exits 0 for every outcome, a check that breaks makes a suggestion `not-tried`, and a record that cannot be written is a warning.
- **The reader is a sub-agent of the author's own session, on the same subscription.** It needs no service, key or second provider. An author who cannot start one writes "Effect not read" in the commit message or hand-back.
- **The unchanged file is judged the same way as the changed one.** Only a problem the unchanged file does not have counts, so old problems never drop a suggestion. Problems are matched by rule, message and place; inside the lines of one edit they are only counted. The type check covers the one file, against the sources and packages of the checkout; it is not the repository's check.
- **The list of recent changes compares the installed release with `effect@4.0.0-beta.73`.** It holds new functions and new optional arguments of the modules both releases have. A module that only moved, a name that only changed its letter case and a deprecated function are not in it. A module that is new as a whole is in the module index. `effect-idioms changes --check` reads only the installed package.
- **The record stays on the workstation**, in `~/.local/state/beep/effect-advice/<repository>.jsonl`, and is never committed. It keeps the path inside the repository and the old and new text, so that judges can read the first 50 suggestions, and no prompt, session id, home path or user name.
