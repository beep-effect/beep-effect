---
title: Nothing limits the type-check work of a package any more
date: 2026-12-28
reversal: Plan the two `quality check-census` steps in CiLane.ts again, as in the parent of the commit that adds this file, then write a new baseline.
governs:
  - src/commands/Ci/CiLane.ts#CI_LANE_DESCRIPTORS
enforcedBy:
  - test/ci-lane.test.ts#type-checks the affected packages in one Turbo run and starts nothing after it
---

Benjamin ruled on 2026-12-25, as part of the great-deletion campaign, that the limit on type-check work per package ends. It compared the compiler's instantiation count of three packages and five fixtures with a stored number. Heavy / Check still type-checks every package a change affects, and every package on `main`.

Nothing refuses these any more:

- a change that makes `@beep/schema`, `@beep/repo-cli` or `@beep/law-practice-domain` much slower to type-check; the length of the Heavy / Check job is what shows it;
- a large `LiteralKit` that pays for `toTaggedUnion` without using it.

Hosted lanes run from a pinned build of this package, which still plans both steps until its pin moves past this change. The command, its baseline and its fixtures stay until then.
