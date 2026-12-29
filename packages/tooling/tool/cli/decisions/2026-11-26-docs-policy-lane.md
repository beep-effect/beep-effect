---
title: docs_only pull requests get the Docs Policy lane
date: 2026-11-26
reversal: Remove the docs-policy lane; docs-only pull requests then need the full Repo Sanity lane to get packet and Markdown policy.
governs:
  - src/commands/Ci/CiLane.ts#ciLaneStepsForTesting
enforcedBy: []
---

A documentation-only diff runs the root Turbo tasks a documentation change can fail (`DOCS_POLICY_ROOT_TASKS` in `src/commands/Ci/DocsPolicy.ts`). `test/ci-docs-policy.test.ts` derives that list from the task inputs in `turbo.json`, and every other task whose inputs match documentation carries a stated reason. Gate requires this job on documentation-only diffs and expects it to skip on code changes.
