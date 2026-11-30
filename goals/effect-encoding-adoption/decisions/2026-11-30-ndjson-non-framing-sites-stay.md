---
title: "Census line splits that are not NDJSON framing stay"
date: 2026-11-30
lane: "feat/encoding-lane-c-ndjson"
reversal: "Move a site to @beep/jsonl Line.records or Ndjson if it becomes a journal or a JSON line stream."
---

apps/practice-kg-mcp/src/smoke.ts:365,465,517 index a smoke run's few response lines by position. packages/tooling/tool/cli/src/commands/Yeet/internal/Handler.ts:1485 finds the last job record in mixed child output. packages/tooling/tool/cli/src/commands/Identity/Registry.ts:332 collapses pretty-printed JSON arrays. packages/tooling/tool/cli/src/commands/Worktree/internal/ResidueReapDrain.ts:200 splits git output. None of them reads or writes a JSON Lines journal or stream.
