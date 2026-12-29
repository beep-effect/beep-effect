---
title: Nothing limits the type-check work of a package any more
date: 2026-12-28
reversal: "Restore the `CheckCensus*` files, their `quality check-census` command and the two lane steps from the parent of the commit that adds this file, then write a new baseline."
governs:
  - src/commands/Ci/CiLane.ts#CI_LANE_DESCRIPTORS
enforcedBy:
  - test/ci-lane.test.ts#type-checks the affected packages in one Turbo run and starts nothing after it
---

Benjamin ruled on 2026-12-25, as part of the great-deletion campaign, that the limit on type-check work per package ends. It compared the compiler's instantiation count of three packages and five fixtures with a stored number. Heavy / Check still type-checks every package a change affects, and every package on `main`.

Nothing refuses these any more:

- a change that makes `@beep/schema`, `@beep/repo-cli` or `@beep/law-practice-domain` much slower to type-check; the length of the Heavy / Check job is what shows it;
- a large `LiteralKit` that pays for `toTaggedUnion` without using it.

The same command could compare, by hand, the errors of a package's build program and its check program. No lane ran it. The "check once" block of `test/build-turbo-outputs.test.ts` still refuses a check config that differs from the build it relies on.
