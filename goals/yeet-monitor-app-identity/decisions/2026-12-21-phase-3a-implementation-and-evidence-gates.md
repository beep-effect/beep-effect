---
title: "Phase 3a implementation and evidence gates"
date: 2026-12-21
kind: checkpoint
reversal: "Reopen the implementation checkpoint and rerun scoped proofs"
---

Phase 3a is implemented in the assigned feature lane from main
`429877dbf49b8b39d73add00b49dbaea7b5855f2`. No phase 3b, worker,
credential, sibling packet, check.yml or turbo.json change is included.
The goal remains active. Parent owns review, publication gaps, merge and
retirement; this lane does not watch or merge.

P0 separates source eligibility from observed run visibility. Its exact
historical retry enumeration and full parity acceptance remain open, as do
natural hosted monitor-class rerun and GITHUB_TOKEN completion-chain evidence.
No live rerun or seeded failure was executed. The proposed eight PR workflow
names and three safe push names are bounded in code and workflow tests;
uncovered workflow/events explicitly require manual attention.

Initial scoped Bun and Node coverage proofs each passed 102 tests across
ci-rerun-runner-loss, yeet-monitor-loop, yeet-wave-rerun and yeet-status-chain.
New final boundary/security checks and the package check are being verified
before the commit. Comment law against the base reports introduced=0 and
findings=0. The durable result and handoff record the final head, final test
counts and the standard worker final-check result without skipped gates.

Final scoped runtime proof: 111 tests passed on Bun and the same 111 passed
on Node with V8 coverage, across the four named suites. The full collector,
planner, and reporter cycle matches all five classes and proves no rerun
write through the monitor's client transport. Additional tests prove current-
head/attempt races, fresh ids and copied evidence across attempts, same-head
second-run suppression, hard-cap overrides, failed-only log reads, withheld
oversized/unreadable logs, incomplete inventories, mixed code-failure refusal,
one-time normalization, and neutralized workflow-command metadata. The last
Effect test-policy scan covers three edited test files with introduced=0.
Package-verify --quick passes lint and check; the final run is recorded in
the durable result. Whitespace, packet JSON, launcher size and monitor POST
removal checks pass. No test result is substituted for hosted evidence.
