---
title: "Seven-day census: both targets missed; the older-branch Heavy skip has no run to prove"
date: 2026-11-30
kind: checkpoint
lane: "goals/ci-gate-reports-closeout"
reversal: "Delete this checkpoint and the 2026-11-30 census run file"
---

The seven-day census after the guidance merged (#3503) is recorded, and both targets are missed.

Command: `bun run beep ai-metrics census --since 2026-11-23T07:07:48Z --until 2026-11-30T07:07:48Z --write-baseline`, rules `census-rules/2026-11-23` (the rules the P4 baseline used). It wrote `standards/agent-output-census/runs/2026-11-30T07-07-48Z--census-rules-2026-11-23.json`. Corpus: 331 Claude Code files (111 sessions, 217 subagents) and 44 active Codex sessions.

| Row | P4 baseline (2026-11-16 to 11-23) | This window (2026-11-23 to 11-30) | Target | Result |
| --- | --- | --- | --- | --- |
| CI-log fetches piped or redirected | 479 of 483 (99.2%) | 502 of 504 (99.6%) | at most 20% | missed |
| Turns fetching a CI log | 427 of 7,224 verification turns (5.9%) | 381 of 8,554 (4.5%) | at most 3.7% | missed |

The turn share fell by a quarter (5.9% to 4.5%) while verification turns rose 18%, but it stays above 3.7%. The filter share did not move.

The filter row does not measure what the target meant. The target expected fetches to stop being piped once the command printed a bounded block. In practice agents pipe `beep ci failures` through `head` as well, and the census counts that pipe as a filter, so the row cannot fall while either form is in use. A rough count over the window's transcript files (command strings, not deduplicated) finds about 180 `beep ci failures` calls against about 1,530 raw log reads (`gh api .../actions/jobs/<id>/logs` or `gh run view ... --log`). Tracked guidance is clean: neither `AGENTS.md` nor any skill names the raw recipe. The raw reads come from out-of-repo agent memory notes and orchestrator prompts that predate P4, and from habit.

Older-branch Heavy skip: no such run exists. Between the heavy wiring merge (8f4208a, 2026-11-25T22:44Z) and 2026-11-30, 462 pull-request runs of Check and Heavy Admit ran on 306 distinct heads, and every head contains a28db02, the commit that added the action. That is expected, because `heavy.yml` checks out `github.sha`, which on `pull_request` is the PR's test merge commit with `main`. Any mergeable PR therefore gets the action from `main`, and the `hashFiles` guard can fire only on a run whose checkout is the bare head. The guard stays as a defensive no-op; nothing failed because of it.

Both misses are findings, not blockers. The goal's deliverables (reports, upload, lookup, `beep ci failures`, guidance) are built and proved; the census measures adoption. The closeout reflection carries the follow-up: a census rule that separates `beep ci failures` from raw log reads, and retiring the raw recipe from the orchestrator prompts and memory notes that still name it.
