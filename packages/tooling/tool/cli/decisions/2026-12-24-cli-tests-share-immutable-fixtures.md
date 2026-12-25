---
title: CLI tests share an expensive fixture only when no case can change it
date: 2026-12-24
reversal: Delete the shared layer in the test file and let each case build its own object again; no assertion depends on the sharing.
governs:
  - test/ci-binary-closure.test.ts#LiveCheckoutLive
  - test/doctest-lane.test.ts#DoctestResolutionsLive
  - test/knowledge-doctor.test.ts#LiveCheckoutLive
  - test/support/CoverageDiscoveryReplay.ts#replayedCoverageDiscovery
enforcedBy:
  - test/ci-binary-closure.test.ts#is deterministic across runs and workspace order
---

Four CLI test files rebuilt the same costly object for every case and took one to four minutes each. The object is now built once per file, under one of these rules:

- The shared object is read-only: a finished closure, a resolved config, a command tree. The binary closure is still checked against a fresh walk.
- A cached result is keyed on everything the real run reads. Coverage discovery replays a real child process only for the same command, environment and package inputs, and never replays a failure. Source text joins the key only for the V8 zero-witness run, the one run that reads it.
- The command tree of HEAD stands in for the working tree's only while git reports no changed command source.

Rejected: a stub inventory for coverage discovery, because most of those cases would then stop proving the real provider.
