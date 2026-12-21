---
title: "P4: the keep test waits on the operator's verdict"
date: 2026-12-18
kind: checkpoint
lane: "feat/lane-cockpit-spike"
reversal: "None needed: a status reading, not a choice."
---

PR #3107 merged on 2026-11-12 (4f1ef2168f), completing P3.

On 2026-12-18 the available shell history contained no command naming
`lane-cockpit`. The session ledger had no mention of the board outside
this lane's dispatch. Neither source establishes whether the operator
tried it for a working day.

At 5ca790aa06, `decodeReportNow` read the live `bun run beep session open --json`
report as `LanesLoaded` with three live rows and no corrupt rows.

P4 stays active until the operator reports whether they reached for the
board before rerunning `session open`. The keep test in the verification
matrix requires that firsthand result. On keep, mark the exploration's
`operator-cockpit` gate fired. On kill, mark it lapsed and remove the lab
with `bun run beep delete-package`. Either outcome requires a decision,
a reflection and a closeout in the final PR.
