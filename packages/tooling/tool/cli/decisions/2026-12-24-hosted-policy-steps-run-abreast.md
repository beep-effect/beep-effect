---
title: A heavy hosted runner starts every Lint Policy step at once with six Turbo slots
date: 2026-12-24
reversal: Return `config.policyLintConcurrency` from `hostedPolicyLintWidth`; at a width of four the plan falls back to the ordered stages.
governs:
  - src/commands/Quality/Quality.plan.ts#HOSTED_HEAVY_RUNNER_POLICY_LINT_WIDTH
  - src/commands/Quality/Tasks.ts#HOSTED_ABREAST_POLICY_LINT_WIDTH
enforcedBy: []
---

On cold full sweeps the longest scan at the time (107 to 130 seconds, since deleted) started 245 to 270 seconds into the lane, and the runner's 8 vCPUs were 66% busy. Nothing orders these steps against each other. They write no shared output, and the one dependent pair (JSDoc inventory, then ratchet) stays in one graph. The longest scan, `lint:opaque-roundtrips`, starts first in a graph of its own, and the rest runs beside it.

The six slots are one for the long scan and five for the other tasks, or three and two when a changed scope needs a state graph. The two law processes take the remaining two of 8 cores. The knowledge doctor takes no slot: it reads only committed Git state, so no task beside it can change its verdict.

The cheap-first order of `policy-cheap-tasks-partition` lets a local run stop early. A hosted run always collects every failure, so there the order only cost time. Local runs and smaller hosted runners keep the stages. The Turbo rollback sweep for deprecated APIs still runs alone, at the full width.

Rejected: a width of eight or more, because peak memory was already 20 to 23.4 of 61.8 GiB at a width of four, and nothing wider has been measured.

Accepted limit: the times and the memory peak of this form are estimates until a hosted run measures them, and no enforcer is listed because the reversal has not been run against `test/lint-policy-abreast.test.ts`.
