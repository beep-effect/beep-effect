# Owners merge, and the orchestrator handles blockers, 2026-12-25

Benjamin asked how orchestration could waste less time, after PR #3949 had sat for hours. T3 Code had quit at 14:40Z
and reopened at 22:24Z, and no agent ran in between. Of the 60 PRs before that, 3 reached a third review round. He
answered two rounds of questions and chose the recommended option each time.

| Ruling | Decision | Rationale |
| --- | --- | --- |
| R19.1 | The session that owns a PR merges it, always. It sends no "final" report. The orchestrator merges only automatic version bumps, PRs whose owner is gone, S11 merges and stacks. | "The owner, always (Recommended)". Owner and orchestrator both watched each PR, and the report added a wait without a check. |
| R19.2 | From review round 3 only P1 and worse findings hold the merge. The owner fixes smaller ones in its next PR the same day. | "Only serious ones after round 2 (Recommended)". Each fix push restarts CI and the 20-minute window. |
| R19.3 | Only a blocker that a session cannot resolve wakes the orchestrator. | "Only blockers (Recommended)". Progress reports cost a turn each and changed nothing. |
| R19.4 | A script without a model reports a PR that nothing moves: to its owner after 30 minutes, to the orchestrator after 60, to Benjamin after two hours. | "Owner at 30 min, me at 60 (Recommended)". A model that polls costs tokens and stops together with T3. |
| R19.5 | T3 Code offers a restart at most once a day, after the morning update. An urgent fix may ask at any time. | "Once a day (Recommended)". A restart interrupts every running agent. |

R19.2 amends "Fix findings where they are found" of 2026-10-24. Findings in rounds 1 and 2 are still fixed in the PR,
and a tracked follow-up issue is still no way to defer fixable work.

## Reversal

Revert the PR that added this file. For R19.5 restore the `.bak-20261226-daily` copies of `t3code-restart-prompt` and
`update-t3code-source` in `~/.local/bin`.
