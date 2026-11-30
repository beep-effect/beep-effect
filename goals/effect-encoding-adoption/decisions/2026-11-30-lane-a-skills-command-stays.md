---
title: "Skills.command.ts keeps its TOML string edits"
date: 2026-11-30
lane: "feat/encoding-lane-a-owned-formats"
reversal: "Move the site to @beep/toml once TomlFormat.modify can append array-of-tables entries and create an indented block table."
---

Lane A. `packages/tooling/tool/cli/src/commands/Skills/Skills.command.ts` edits `.codex/config.toml`. `TomlFormat.modify` rewrites `enabled = true` in place byte for byte, but it cannot append a `[[skills.config]]` entry (array-of-tables index out of bounds), and it creates a missing `[skills]` table only as an inline table. The indented block layout of the existing file cannot be reproduced, so the edit is not byte-identical and the site stays on its string edits. Changing the engine is outside lane A (engine internals are fixed). Rejected: accepting an inline-table rewrite of the operator's Codex config.
