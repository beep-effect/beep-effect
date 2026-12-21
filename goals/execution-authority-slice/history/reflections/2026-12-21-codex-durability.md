---
goal: execution-authority-slice
agent: codex
date: 2026-12-21
trigger: on-demand
confidence: high
findings:
  - category: implementation-improvement
    confidence: high
    instruction: Persist immutable prepared evidence before publishing a graph that carries its evidence pointer.
    explanation: The #3780 implementation could commit a graph before its first sidecar write and reused artifact names when a semantic state recurred. Physical failure injection and A-B-A-B coverage now test both boundaries.
  - category: tooling-friction
    confidence: high
    instruction: Test changed behavior inside each owning package's coverage run.
    explanation: Hosted job 156808727954 found handler and provenance coverage regressions despite successful cross-package MCP integration tests.
todos: []
---

# Durability follow-up reflection

## Summary

The initial link work made attribution correct when all writes succeeded. The review found
that attribution was not recoverable across partial persistence failures and recurring graph
content. The follow-up makes evidence publication and the graph commit association explicit.

## Tooling experience

The real filesystem adapter is essential: a mocked exporter cannot prove which bytes exist
before graph rename. The fault fixture uses the actual link, sync and rename boundary for
proposal and verified repair. Bounded package jobs share the worker queues; no duplicate job
is started to bypass a queued check.

## Implementation improvement opportunities

UUID-only artifact names and unique Session/activity IDs distinguish repeated semantic states.
The reserved namespace remains immutable even through a generic write. Exact source bytes
are fenced just before graph publication. Unreferenced sidecars remain prepared evidence and
cannot be mistaken for a returned successful mutation.

## Goal & prompt critique

Successful-path ledger linkage was insufficient acceptance evidence. Include first-write
failure, partial evidence, stale-save and recurrence cases in the original mutation contract.
An ordinary desktop save also rewrites the graph. The regression in #3799 now runs that save
between a governed edit and later attempts, then recovers the committed history in a fresh
process. A transport-only test would have missed the loss of the evidence pointer.

## TODOs worth codifying

No separate deferral: persistence fixes and package-owned coverage ship together in this lane.

## Lessons (confidence-tiered)

- **HIGH:** A graph fingerprint identifies content, not a distinct mutation.
- **HIGH:** Sync evidence bytes and directory entries before publishing the graph pointer.
- **HIGH:** An uncommitted prepared artifact is not a successful edit; propagate failures.
- **MEDIUM:** Fail closed on an abandoned writer lock rather than evicting an in-flight owner.
- **HIGH:** Preserve a rooted commitment chain; retained prepared files alone do not prove history.
- **HIGH:** A post-rename failure needs explicit uncertainty and exact recovery bytes.
- **HIGH:** A later cooperating writer cannot invalidate this call's committed snapshot response.
