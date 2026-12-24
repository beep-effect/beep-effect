---
title: Repo Sanity runs its steps three at a time on GitHub Actions and one at a time elsewhere
date: 2026-12-24
reversal: Set REPO_SANITY_STEP_CONCURRENCY to 1.
governs:
  - src/commands/Ci/CiLane.ts#REPO_SANITY_STEP_CONCURRENCY
  - src/commands/Ci/CiLane.ts#runCiLaneSteps
  - src/commands/Ci/CiLane.ts#runsOnGithubActions
enforcedBy: []
---

On the hosted checkout no step writes a tracked file or a git ref, and none reads what another step wrote, so they run abreast, three on the 4-vCPU runner. The two longest start right after the workflow lint. Every red is still collected, and each step prints as one block under `[beep-cli] <step> output:`, the line `beep ci failures` reads.
Reads tracked files, manifests or git history only: `workflow-lint`, `model-first`, `catalog-usage`, `private-home-paths`, `comment-law --check`, `coverage-owners`, `changeset-status`, and `skills update --check --offline`. `check-census --stamp-only` reads its baseline and asks `tsc` for its version; the shared `.beep/quality` scratch belongs to its sampling modes.
`shadcn` is an uncached, read-only oxlint task. Its Turbo process and those of the nested group run different tasks and write separate summary and cache files.
`repo-scans` is five Vitest suites that read the checkout; Vitest's own files stay in ignored `node_modules`.
The nested `github-checks repo-sanity` group keeps its nine lanes in order inside one step, now with `--collect-all`. Its type-checks emit nothing and keep no build info. It is the only step that can move a git ref: outside GitHub Actions it fetches `origin/main`, which `changeset-status` reads. That is why other runs stay in plan order, one at a time, which also keeps a shared host at one step's memory.

Rejected: a second phase for `changeset-status`, which orders one ref read but still triples a local run's memory; and one job per step, which adds hosted jobs.
