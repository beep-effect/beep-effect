---
title: The portable home convention sets anchor ratified decision A3
date: 2026-11-27
reversal: Record a decision that supersedes A3 and repoint both sets to it.
governs:
  - src/commands/Knowledge/Knowledge.refs.ts#PORTABLE_HOME_CONVENTIONS
  - src/commands/Knowledge/Knowledge.refs.ts#PORTABLE_HOME_EXACT_CONVENTIONS
enforcedBy: []
---

Anchor for decision A3 of the archived knowledge-surface-automation goal
(https://github.com/beep-effect/beep-effect-goals-archive/tree/main/goals/knowledge-surface-automation,
`research/p1-t2-mini-grill-decisions.md`), with the exact-only `~/Downloads` choice in
`research/p3-report-refs-rewrite.md`. The bare home root `~` names no machine-local file: upstream
skill mirrors use `~/` as an import-alias spelling and as the generic "your home" placeholder.

`~/.local/share/agent-handoffs` joined the prefix set on 2026-11-29. R14 (beep-effect #3707) made it the
standard folder for `op-human` handoff scripts on every operator machine.

The prefix left the set on 2026-12-04. R15 (beep-effect #3738) retired those handoff scripts and their folder:
agents store secrets through the PATH `op` shim, so no document names the folder as a live path.
