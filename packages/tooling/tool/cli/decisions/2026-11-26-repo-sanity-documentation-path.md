---
title: Repo Sanity runs a narrower step set on documentation-only diffs
date: 2026-11-26
reversal: Run the full step set on documentation-only diffs again.
governs:
  - src/commands/Ci/CiLane.ts#ciLaneStepsForTesting
enforcedBy: []
---

Repo Sanity is a required check and Docs Policy is not, so the documentation path keeps the checks a documentation change can fail: the home path law, the model-first lint, the repository scans and the skills lock. A `SKILL.md` edit is a documentation diff, which is why the skills lock check runs on both paths. It runs with `--offline` because the plain check fetches upstream through a rate-limited API.
