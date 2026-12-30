---
title: "Verify model reports independently within the nightly property workflow"
date: 2026-12-30
reversal: "Move the job to a separate schedule while preserving its required reports and replay instructions."
---

Run all three domain suites in a read-only job on the existing nightly schedule.
The job can fail independently of the property sweep and does not open a
property-law issue. Require a fresh report directory and check the revision
against the event before running tests. Attempt all suites even after one fails.

Use the PR proof and negative-fixture checks unchanged. Require the deeper
search titles, bounds and counts in the nightly reports. Retain verified
results, the revision, package tree, lockfile and Alchemy tree IDs, and replay
instructions for 30 days. A failed suite identifies where to investigate.
It does not establish a reproducible invariant violation by itself.
