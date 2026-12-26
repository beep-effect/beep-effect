---
title: "The count starts with the main run of #3970"
date: 2026-12-26
reversal: "Count from another full main run whose commit has the same CI jobs."
---

Question: which main run is the first of the twenty?

Answer: run 51909107519, the main run of commit 5953679dc77 (#3970), which merged at 06:26 UTC. That pull request deletes `@beep/annotation` and `@beep/epistemics`, which takes their tests out of the jobs `unit-b` and `unit-c`.

Two rulings by Benjamin on 2026-12-26 lead here. First, a campaign pull request that changes CI jobs waits, "so that all twenty test the same jobs". Then, relayed by the orchestrator at 06:15 UTC, #3970 merges at once, before the count is done. Both hold when the count starts with #3970: every other change to a CI job still waits until the twenty runs are counted. A pull request in which `policy-fingerprint --write` only adds or removes rows of a generated `inputs` list in `turbo.json`, such as #3976, changes no job and does not wait.

This replaces the 23:23 UTC limit in "The count of twenty main runs starts after CI divides the CLI tests itself". Every full main run from the first one on counts, also one with a red job. A run that a newer commit replaced before it started has no jobs and does not count. A repair of main that has to change a CI job starts the count again.

Rejected: keep the runs since #3969 (51899688007 and later) and go on counting. Their slowest job took 185 seconds, but two of their jobs ran more tests than the same jobs do now, so the twenty would not test the same jobs. Starting again costs those few runs.
