---
title: "D8. Every check stays; only exact repeats go"
date: 2026-12-24
lane: "goals/ci-under-five-minutes"
reversal: "Name the check and its new schedule in a decision file here"
---

Question: may any check be weakened, delayed or dropped to get jobs under five minutes?

Answer: no. Every check still runs before merge at the same depth. A check is removed only where another job proves the
same thing on the same commit, and the pull request shows that.

Rejected: lighter property runs on pull requests, which save at most about 50 s because most of the time is module
loading; moving coverage, property tests or full docgen after merge.
