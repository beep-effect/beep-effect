---
title: The route corpus runner retries a failed job listing once in smaller pages
date: 2026-11-26
reversal: Drop the ROUTE_CORPUS_JOB_FALLBACK_PAGE retry so a transport failure on full pages fails the call.
governs:
  - src/commands/Ci/RouteCorpus.ts#makeRouteGithubRunner
enforcedBy: []
---

GitHub can answer 502 for every 100-job page of a run attempt that reads cleanly at 30 jobs a page. The runner therefore tries the listing once more in smaller pages. If that fails too, the call fails.
