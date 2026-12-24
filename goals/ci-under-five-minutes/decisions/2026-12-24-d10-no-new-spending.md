---
title: "D10. No new spending"
date: 2026-12-24
lane: "goals/ci-under-five-minutes"
reversal: "Raise maximumCount in packages/tooling/infra/ci-runners/src/Config.ts under a budget ruling"
---

Question: may the self-hosted pool grow?

Answer: no. The heavy pool stays at five machines. Build and Doctest move to free hosted runners if their memory fits
there. Docgen and Lint Policy pieces may wait longer for a machine, which the target does not count.

Rejected: a cap of six, the top of the current budget; a cap of eight, the top of the account quota.
