---
title: "Hand-written YAML and TOML emission and edits move to the @beep engines"
date: 2026-11-29
lane: "feat/effect-encoding-adoption"
reversal: "Revert the site to its string template."
---

Operator ruling 2026-11-29 (round 2). The rule is no hand-written format code: the Effect module, or the @beep package where one owns the format. Goals/Decisions.ts and the repo-workspaces pnpm-workspace templates move to @beep/yaml stringify; Skills.command.ts moves to @beep/toml edit. Rejected: leave them and list them.
