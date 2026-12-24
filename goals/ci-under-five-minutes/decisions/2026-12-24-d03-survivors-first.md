---
title: "D3. Fix the jobs that outlive great-deletion now"
date: 2026-12-24
lane: "goals/ci-under-five-minutes"
reversal: "Re-pack packages/law-practice/server/vitest.shards.json and vitest.integration.shards.json for the 3:30 budget"
---

Question: how does this goal line up with great-deletion, whose phase 5 deletes the citation engine and whose
phase 6 deletes the unused repo CLI groups?

Answer: start now on the jobs that outlive the deletion. No work goes into the citation shards. The goal is only fully
met once great-deletion phase 5 has landed.

Rejected: pulling the citation deletion forward; re-sharding the citation tests now.
