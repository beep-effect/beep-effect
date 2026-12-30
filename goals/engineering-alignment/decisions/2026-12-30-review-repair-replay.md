---
title: "Bind Review lock repairs to the failing revision and prospective merge"
date: 2026-12-30
reversal: "Replace the dispatch and run lookup together. Retain open findings and require equivalent paired evidence before allowing affected merges."
---

Run **Review Lock Repair** from main for each affected open nightly finding.
Use the default `repair` phase, the issue number, the recorded failing commit
and the full candidate commit.
Merge the current main into the candidate first. This makes its tree the one
under review. A changed base or candidate requires a new dispatch.

The read-only jobs reproduce the forbidden write and run the same schedule
on the candidate in separate hosted checkouts. Each runner restores the failing
revision's regression file after installation so later edits cannot replace the
schedule. All other tracked files must match the target.
A third job checks both reports with the verifier from
main. This relies on normal code review of the test runner and its dependencies.
A passing candidate alone cannot demonstrate a repair.

The merge command rechecks open findings and requires the latest matching
dispatch for each affected finding to have succeeded. It examines up to 100
dispatches on that base. Dispatch again if the evidence has aged out.
The ordinary merge checks still apply.

Keep the issue open through the merge. Dispatch the `landed` phase with the
exact landed commit as the candidate. It must follow the failing revision and
be reachable from the dispatch commit on main, even if main has advanced.
The distinct run title keeps closing evidence out of the pre-merge gate.
After verifying that the issue still
describes the same revision and schedule, record the successful landed run
on the issue and close it. A failed run or infrastructure error leaves it open.
