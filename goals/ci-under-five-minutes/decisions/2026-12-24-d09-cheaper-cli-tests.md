---
title: "D9. Make the slow repo CLI tests cheaper, then split them"
date: 2026-12-24
lane: "goals/ci-under-five-minutes"
reversal: "Re-pack packages/tooling/tool/cli/vitest.shards.json; the test rewrites stand on their own"
---

Question: how do the repo CLI tests get under five minutes, given that great-deletion phase 7 replaces the CLI core
later?

Answer: rework the slow files first, then split. About 17 files hold 1,557 of the 2,966 file seconds that survive the
deletion. The model then needs about 21 jobs. Pull request #3861 already covers `schema-idioms-command` and
`ci-runner-security`, so this goal leaves those to it.

Rejected: only splitting, about 31 jobs; waiting for phase 7, which has no date.
