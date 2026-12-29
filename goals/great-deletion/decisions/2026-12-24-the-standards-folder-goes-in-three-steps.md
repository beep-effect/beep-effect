---
title: "The standards folder goes, in three steps"
date: 2026-12-24
reversal: "Restore the paths from the recovery tag or from the parent of the deleting commit"
---

The operator, during step 1: clean up the standards directory too, and align
most things with inventory-import. That repository has no top-level standards
folder. It keeps short prose rules under its docs, and a handful of small
machine baselines in one ledgers folder.

The folder holds 737 files here, most of them generated. It goes in the phases
that already touch its readers:

- P2 deletes the ledgers whose gate goes with them: the cache baseline, cache
  conformance and cache qualification records, the schema catalog, the
  instrumentation catalog, the agent output census and the reports built from
  them.
- P7 deletes or shrinks the ledgers a live gate still reads: coverage, vitest
  and schema-first inventories, the fallow files, the policy-tools fingerprint,
  the comment law and the effect-law allowlist. A survivor moves to a ledgers
  folder.
- P9 replaces the prose with short rule files under docs and one architecture
  document, written for the new layout. The memory-architecture packet goes
  with the memory store, and its one-line ruling stays in `AGENTS.md`.

The split into phases is the agent's design. The operator asked for the
cleanup, not for this order.
