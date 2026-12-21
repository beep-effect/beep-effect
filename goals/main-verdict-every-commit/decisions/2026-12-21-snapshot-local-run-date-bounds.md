---
title: "Validate original run dates against each evidence capture"
date: 2026-12-21
kind: checkpoint
lane: "feat/main-verdict-offline-decision-20261221"
reversal: "Revert this timestamp and validation-stage correction while keeping re-dispatch inactive and the offline decision under review."
---

Independent recheck found that a run updated after the initial capture but before the recheck could pass the earlier date guard. Both snapshots now validate every main Check run against its own capturedAt, including non-selected census rows and completed runs outside the census. A happy path with distinct legitimate capture times and the reported future-of-initial-capture case are deterministic fixtures. The base-scoped Fallow audit also exposed introduced complexity in the decision entry point and census callback. Named control, snapshot, row-verdict and candidate stages now apply the same fail-closed controls within existing thresholds; no root inputs, thresholds, baselines or manifests change. Fallow audit and health against 429877dbf4 pass with zero findings; the actual Go compiler reports effect-tsgo 0.74.4 and validates the relevant package. This remains a staged offline proposal, with no workflow, raw REST adapter, live read/write integration, rerun or automation. Independent review and the existing activation, exclusive-claim, immediate revalidation and hosted scorecard gates remain open. P1 stays in progress and P2b stays pending.
