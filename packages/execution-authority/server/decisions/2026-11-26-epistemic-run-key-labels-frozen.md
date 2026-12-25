---
title: The tier-gate and egress run-key labels keep their epistemic- prefix
date: 2026-11-26
reversal: Mint new run-key prefixes and make every reader accept both, because digests of existing runs use the old ones.
governs:
  - src/GovernedTierGate/GovernedTierGate.gate.ts#makeGovernedTierGate
  - src/GovernedEgress/GovernedEgress.fetch.ts#makeGovernedEgressFetch
enforcedBy: []
---

The `epistemic-run/` and `epistemic-egress/` run-key prefixes stay byte for byte. They are digest inputs, so a new prefix changes every run key and existing runs stop matching. Config symbols, span names and log subsystems are not digest inputs and use the slice's own name, `ExecutionAuthority`. This file governs the two sites that build the prefixes.
