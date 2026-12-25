---
title: "D1. The target is runner time"
date: 2026-12-24
lane: "goals/ci-under-five-minutes"
reversal: "Restate the metric in SPEC.md; the budget check reads the same definition"
---

Question: what does "under five minutes" measure for a CI job?

Answer: runner time, from the runner starting the job to the job finishing, on green first attempts, cold cache
and slow runner included. Waiting for a free runner is reported beside it and does not decide pass or fail.

Rejected: runner time at p95 only; queue wait plus runner time, which depends on branch load and the 60-job limit;
the whole run under five minutes, which needs dropped or deferred checks.

D7 sets the share of jobs that may run over.
