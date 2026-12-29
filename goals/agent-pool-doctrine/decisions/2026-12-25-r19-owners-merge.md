---
title: "R19: Owners merge their own PRs, and the orchestrator handles blockers"
date: 2026-12-25
lane: "docs/orchestration-rules"
reversal: "Revert the PR that added the R19 record"
---

The session that owns a PR merges it. From review round 3 only P1 and worse findings hold a merge. Only a blocker wakes
the orchestrator. A script reports stuck PRs after 30 minutes, 60 minutes and two hours, and T3 Code offers a restart
once a day.
The R19 record, `goals/agent-pool-doctrine/history/2026-12-25-owners-merge.md`, holds the rulings.
