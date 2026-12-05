---
title: The beta.88 optional Platform members wait for the first model that needs them
date: 2026-12-05
reversal: Implement import, rewrite, rewriteStatus, compact, ModelHost.decision, ViewStore.revised, ProjectionStore.revised and StreamStore.revise on Postgres, mirroring the InMemory platform, and add each to the conformance suite.
governs:
  - src/AlchemyPostgresPlatform.ts#layer
enforcedBy: []
---

`@alchemy.run/domain` 2.0.0-beta.88 added optional Platform members for Decisions, Rewrites, Compactions and imports. The Postgres platform implements every required member of the beta.88 contract and none of these optional ones, so it cannot host a model that declares a Decision, a Rewrite or a Compaction. No model in the repository declares one.

Operator ruling 2026-12-05: defer them and add each member when a model first needs it, rather than implementing them in the beta.88 migration.

Rejected: implementing all of them now, which is substantial storage work with no consumer; implementing only `ModelHost.decision` now, for the same reason.
