---
title: Share CLI report readers and process capture
date: 2026-12-30
reversal: Restore the separate readers and capture routines with the cache assertions intact.
---

Keep the Fallow input readers private to the CLI. The workflow and report
validators read the same comma-separated inputs and object fields. The
boundary and quality commands extract the same JSON text before decoding.
Keep metadata diagnostics separate from raw artifact and freshness checks
so a single run can still report every mismatch in its original order.

Read stdout concurrently with the exit status for both CI change profiles
and pinned diffs. A failed diff still leaves all verification profiles active.
Keep Turbo cache counts independent from the five longest positive durations.
