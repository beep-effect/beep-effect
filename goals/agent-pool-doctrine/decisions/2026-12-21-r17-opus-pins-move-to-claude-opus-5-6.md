---
title: "R17: Opus pins move to claude-opus-5-6"
date: 2026-12-21
reversal: "Restore claude-opus-5-5 in Models.seed.ts and the workstation manifest, re-project with beep models, then restore the pins listed under Reversal"
---

Benjamin directed the move from Opus 5.5 to Opus 5.6 for every default. Roles, order and efforts are unchanged.
`junie.volume` stays on `claude-opus-5-5` because Junie 26.12.2 rejects the new id. The bare 5.5 id therefore
stays out of the global superseded list and is recorded per binding.
The R17 record, `goals/agent-pool-doctrine/history/2026-12-21-opus-5-6.md`, holds the rulings and evidence.

## Reversal

`beep models` re-projects the seed and manifest values only. These pins are written by hand and need restoring too:

- The model in the seven `.claude/agents/*.md` frontmatter blocks, to `claude-opus-5-5`.
- The new-instance default and its model block in `AccountsPool.logic.ts`, to `claude-opus-5-5`.
- The `claude` and `proxy-opus` profiles in `Library.mine.runner.ts`, to `claude-opus-5-5`, and its `cursor` profile, to
  `claude-opus-5-5-medium`.
- The default reviewer in `Drawings.critics.ts`, to the name `claude-opus-5.5` and the model `claude-opus-5-5`.
- The QA judge, all in one change so the launch hint and the recorded judge agree with the projected `qa.judge` row: the
  next step in `JudgePack.ts`, the vision-judge line in `Drawings.command.ts`, `browser-qa-loop/SKILL.md`, and the
  `judge.model` value in `judge-prompt.md` and `drawing-judge-prompt.md`, to `claude-opus-5-5`.
- The help text, printed next steps, skills and tests that name those values.

The `--reviewers` name moves with the model, as in earlier generations. An old name is rejected with the list of known
names, so a run never records findings under a model that did not produce them.

Keep `junie.volume` on `claude-opus-5-5`, and keep `claude-opus-5-6` accepted as an account-pool model.
