---
title: "Confirm a late Review write in a fresh process"
date: 2026-12-30
reversal: "Remove the isolated invocation and the paired report reader together. Retain prior findings and the ordinary lock regression."
---

When the nightly Review suite fails, run only the lock regression again on
the recorded revision. Require the same three inputs and a single
`VerdictRecorded` event after the lock in both failed assertions. Other
failures in the full suite can accompany a broken lock guard.

The isolated process must fail only that assertion. A crash, a missing report,
a different outcome or a changed checkout cannot confirm this violation.
Keep the nightly job failed in all cases. Save the validated pair with the
revision and input identities separately from unverified diagnostics.

This evidence establishes one counterexample. It cannot clear an open finding
or replace a proof or a bounded search.
