---
title: "D6. Twenty full main runs in a row prove it"
date: 2026-12-24
lane: "goals/ci-under-five-minutes"
reversal: "Restate the evidence rule in SPEC.md's acceptance criteria"
---

Question: what proves this goal is done?

Answer: twenty consecutive full runs on main that meet the target, plus the latest three runs of each nightly, deploy
and release workflow.

Rejected: one clean week, because any job change restarts it and ci-lane-economics never closed one; five full runs,
because a slow runner may not turn up.

D7 sets the share of jobs that may run over inside those runs.
