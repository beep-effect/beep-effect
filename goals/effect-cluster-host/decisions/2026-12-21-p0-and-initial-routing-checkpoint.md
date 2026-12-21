---
kind: checkpoint
title: "P0 complete; first compatible routing slice prepared"
date: 2026-12-21
lane: "effect-cluster-host-p0"
reversal: "Reopen P0 if a compatible release or immutable upstream evidence changes the comparison"
---

P0 compares the November prototype against published beta.88 and immutable
upstream main. The current release is compatible with the repository's existing
Effect version. Already-released fixes are not reintroduced. P1 has an initial
runner-routing patch and focused source/compiled-entry canaries; its strict
shard-fencing work remains open. See `research/UPSTREAM-COMPARISON.md`,
`research/PATCH-LEDGER.md` and `research/VERIFICATION.md` for the evidence and
verification boundary. Publication and merge belong to the parent lane.
