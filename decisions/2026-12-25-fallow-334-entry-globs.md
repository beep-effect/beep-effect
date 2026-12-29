---
title: Fallow stays at 3.34.1 until the findings of a newer release are triaged
date: 2026-12-25
reversal: Take the entries under governs out of their files, then delete this file.
governs:
  - syncpack.config.ts#heldDependencies.fallow
enforcedBy: []
---

The findings of the 3.34 entry globs are triaged and 3.34.1 is the pin. On 2026-12-28 Fallow 3.59.1
showed 55 more dead-code findings, 19 of which fail the gate: 17 unused types and 2 unused class
members. Fallow 4 also refuses `.fallowrc.jsonc` until `fallow migrate v4` rewrites it, and it changes
the JSON reports that `beep quality fallow` reads.

Ends when: the Fallow gate passes on a branch with the newer release and no new baseline row.
