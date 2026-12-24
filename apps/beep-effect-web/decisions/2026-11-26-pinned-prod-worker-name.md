---
title: The prod Worker keeps a pinned physical name
date: 2026-11-26
reversal: Remove productionWorkerName once the S3 state holds a completed Website record; the generated name is then authoritative.
governs:
  - alchemy.run.ts#productionWorkerName
enforcedBy: []
---

Alchemy names a Worker with a random instance id kept in state, so an empty S3 stage mints a second name. That Worker cannot take beep-effect.com from the live one, and every prod deploy fails. With the name pinned, the planner finds the live Worker as owned and adopts it.

Rejected: the state-generated name, which minted a second prod Worker after the move to the S3 store.

Accepted limit: transitional; the pin goes once the S3 state holds a completed Website record.
