---
title: "No local check before a push"
date: 2026-12-25
reversal: "Revert the pull request that deletes the local check command"
---

Agents push without a local check, for good. The local check command, its receipt
and the code that shares out local compute go, about 17,000 lines. An agent can
still check a single package.

A pull request opens as ready for review, so all its checks run at once. While the
work goes on, the label `owner-merge-hold` stops the merge. This replaces the rule
of 2026-11-13. A draft gets the light checks only. No label starts the heavy checks
for an outside contributor.
