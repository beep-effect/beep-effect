---
title: "D12. The plan is confirmed, with three smaller choices"
date: 2026-12-24
lane: "goals/ci-under-five-minutes"
reversal: "Restore .github/workflows/cache-warm.yml from the parent of the deleting commit"
---

The operator confirmed the plan in PLAN.md and three choices the agent made:

- Delete the Cache Warm workflow. Its last four scheduled runs failed, and pushes to main already write the same cache.
- Leave Release Desktop to great-deletion, which removes the app it builds.
- Keep Certainty Nightly until this goal closes, because it reports CI times.

Work goes out in small pull requests, at most three open, merged through the normal gate. The agent comes back only for
spending, a weaker check, or a contradiction with a ruling.
