---
title: "Share graph evidence labels between Matters and Intake"
date: 2026-12-29
reversal: "Move the two label schemas into Matters when Intake no longer interprets them. Keep the historical identifiers and verify the bundle fixtures before removing the kernel exports."
---

Matters reports how a graph row was attributed and how much confidence its source warrants.
Intake uses those same labels to keep a recycled or mention-based match from silently
settling a docket question. The shared kernel owns the two closed vocabularies.
The lookup request, result, typed failure and system port belong to the Matters contract.
A reference match never grants access. Principal-facing reads still go through the matter wall.

The original package entry points re-export the same objects during migration. Keep the
existing schema identifiers and service key so a provider registered through the old
entry point can satisfy a consumer of the new contract.
