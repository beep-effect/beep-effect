---
title: "Window 8 restarted when Inventory Import joined the production fleet"
date: 2026-12-19
kind: checkpoint
reversal: "Supersede these bounds on the next verified change to the required ruleset, job graph, allocation or overflow routing."
---

Window 8 runs from **2026-12-16T01:17:09Z through 2026-12-23T01:17:09Z**. P3 remains open. The December 12–19 interval spans two fleet configurations and cannot establish a seven-day verdict.

The checked production apply completed at 01:17:09 UTC on December 16. It admitted Inventory Import to the shared fleet after the earlier apply failed. The overflow group now admits both repositories and eight named workflows. An Inventory Import job started on that group at 01:37:02 UTC. The later runner deploy on push skipped. [Checked apply](https://github.com/beep-effect/beep-effect/actions/runs/49690630205/job/153063140608) · [Partner pickup](https://github.com/beep-effect/inventory-import/actions/runs/49692449318)

Ruleset 10240248 remained at version 54940515. Before the apply, #3768 updated action versions within existing jobs. Then #3770 changed the Check job graph and Test Plan overflow routing to account for shared demand. The subsequent binary pin preceded the apply. At the December 19 read, BEEP_SHARD_OVERFLOW was on, the repository had no BEEP_SHARD_OVERFLOW_USAGE variable, and all 17 usage-workflow runs had skipped. Missing partner counts keep shards hosted. [Routing change](https://github.com/beep-effect/beep-effect/pull/3770)

At the new cutoff, recheck admission and overflow activation, then report required wait and duration p95s, shard pickup, branch load and separate PR and push results. Compare Test Plan routing decisions, including hosted fallback, with slow shard pickup.
