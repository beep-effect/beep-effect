---
title: The Docgen lane runs as three shards that together cover every package once
date: 2026-12-24
reversal: Restore the single docgen job in heavy.yml; without BEEP_DOCGEN_SHARD the command runs the whole proof.
governs:
  - src/commands/Docgen/internal/Shard.ts#docgenShardPackages
  - src/commands/Docgen/internal/Shard.ts#docgenShardTurboArgs
  - src/commands/Docgen/internal/Local.ts#runDocgenLocal
enforcedBy:
  - test/docgen.test.ts#gives every package to exactly one shard
  - test/docgen.test.ts#runs a full proof as three shards that cover every package once
  - test/docgen.test.ts#runs a scoped proof as shards that cover every selected package once
  - test/docgen.test.ts#fails on a malformed shard instead of running the whole proof
  - test/ci-docs-job-admission.test.ts#reports Heavy / Docgen from an aggregate that is skipped only when every shard succeeded or the lane is skipped
---

A cold Docgen run took 7:22 on one 16-vCPU runner with the processors 95 % busy, so more concurrency on one machine cannot bring it under five minutes. Three machines can: the recorded package times split into 746, 731 and 786 package-seconds.
Every shard sorts the configured packages by path and takes every third one. All shards read the same checkout, so they agree on the list without talking to each other.
The first shard excludes what the others own instead of naming its own packages. A package with a docgen script and no `docgen.json` is in no shard's list, and Turbo still runs it there.
A malformed `BEEP_DOCGEN_SHARD` fails. An empty one counts as absent and runs the whole proof. An older checkout ignores the variable, so each of its shards runs the whole proof: slower, never weaker.
Each full shard checks that no two packages of the whole workspace share a docs path, because a shard's own aggregate step sees only its share.
The job named `Docgen` keeps the required check. It is skipped when all three shards succeeded and fails in every other state.
Rejected: a list of packages per shard in the workflow, which a new package would silently miss. Rejected: balancing by recorded times, which needs a file to maintain for a gain of a few seconds.
