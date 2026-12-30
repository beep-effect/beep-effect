---
title: Verify the exact merge group before admitting changes to main
date: 2026-12-30
reversal: Restore the saved main ruleset before removing merge group support. Keep the direct gated merge path available for repositories without a queue.
---

The requested CI scope includes the merge queue. A check on a pull request
alone cannot establish that its changes compose with earlier queued changes.
Run Gate, Secret Scanning and Security on the candidate that would land.
Use the event's base and head for affected checks and evidence. Keep the
pull request checks and the independent push checks on main.

The CLI must verify the reviewed head and existing admission conditions
before enqueueing. Enqueueing does not prove a merge. A hold applied while
queued must prevent landing. Preserve the review window, merge ownership
and independent branches until those policies are decided separately.

Before enabling the rule, save the current ruleset privately and prove that
all required contexts can report on a merge group. Verify the rollout with
an admitted change and a refused entry. Record only sanitized evidence.
