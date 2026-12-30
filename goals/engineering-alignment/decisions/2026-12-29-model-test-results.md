---
title: "Check individual model tests in unit reports"
date: 2026-12-29
reversal: "Replace the named checks when the verifier can require equivalent per-model evidence directly. Retain the skipped-proof regression."
---

Vitest can mark a file as passed when it skips one of its tests. The unit
producer checks the required file against its planned inventory and requires
one passing assertion per registered title in the shard that ran the file.
The collector already checks that the shards cover the inventory exactly once.

Keep the registered titles and paths in sync with test renames. The current
model packages each run one unit command. Before splitting one into multiple
commands, assign each obligation to its owning command.

This check establishes execution of the named tests. It cannot establish
which solver inputs ran or how many cases the search explored. Those facts
belong in the verifier's evidence for the candidate revision.
