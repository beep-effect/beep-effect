---
title: "The count starts with the main run of #3969"
date: 2026-12-26
reversal: "Count from another full main run whose commit has the same CI jobs."
---

Question: which main run is the first of the twenty?

Answer: run 51899688007, the main run of commit 3d2ffaec111 (#3969). It is the last commit that reached main before 05:00 UTC on 2026-12-26. After that time the code deletion campaign changes no CI job until the twenty runs are counted.

This replaces the 23:23 UTC limit in "The count of twenty main runs starts after CI divides the CLI tests itself". Benjamin's ruling stays the same: a campaign pull request that changes CI jobs waits, "so that all twenty test the same jobs". The later time let the campaign finish its changes to the policy jobs first: #3949, #3953, #3958, #3960 and #3966.

Every full main run from that one on counts, also one with a red job. A run that a newer commit replaced before it started has no jobs and does not count. #3970 takes a package out of two test jobs, so it waits. A repair of main that has to change a CI job starts the count again.

Rejected: start at the run of #3966, the last change to the steps of a job. #3969 still changed the inputs and code of tasks that the policy jobs run, and starting two runs later costs a few hours at most.
