---
title: "Record a confirmed successful empty run as a pass"
date: 2026-11-29
lane: "t3/typed-admission-backpressure"
pullRequest: 3688
reversal: "Revert the reducer and reporter changes, then restore the previous AC-L4 wording and package documentation."
---

This supersedes the empty-run verdict in the gate-report-core decisions of November 19 on empty exits and reason precedence. When the adapter reports a passing result and an explicit exit code of zero, a run with zero collected items and no failures passes with its zero counts intact. This preserves the meaning of Vitest passWithNoTests for packages that have no integration suite. An unknown exit on an unaccounted empty run remains errored. A nonzero exit, a failing tool reason, a recorded fault or a policy breach still prevents a pass. Watch iterations supply no process exit status. The reporter never changes the tool exit status.

The affected integration run for PR #3688 reported some-fail for the annotation package even though its generated command exited zero and collected no tests. The regression fixture runs the same integration filter against a package with a unit suite and no integration suite. It checks the successful empty record and the separate nonzero case. The console keeps the zero collected count visible in its one-line success output.
