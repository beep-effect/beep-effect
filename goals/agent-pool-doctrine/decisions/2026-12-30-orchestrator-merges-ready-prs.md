---
title: "The orchestrator merges every ready PR, and an owner may merge its own first"
date: 2026-12-30
lane: "docs/orchestrator-merges-ready-prs"
reversal: "Revert the PR that added this file. R19.1 then applies again: the owner merges its own PR."
---

Benjamin asked why the orchestrator had not been merging PRs itself, as it does in inventory-import. R19.1 of
2026-12-25 was the reason: it left each merge to the session that owns the PR. An owner that sleeps, waits for an answer
or works on its next change then leaves a ready PR open, and every later PR on the same files gets another conflict.

He chose "Orchestrator merges all (Recommended)":

- The orchestrator merges each PR as soon as the gate passes, whoever owns it.
- An owner may still merge its own PR first.
- A PR with the label `owner-merge-hold`, a draft and a PR with an open review thread stay open.
- The gate does not change: `bun run beep pr merge <n> --head <sha>` decides, and nothing overrides a hold.

The option read "Same as inventory-import". There the orchestrator watches each open PR until it merges, so it does that
here too.

This amends R19.1, and the part of R19.3 that kept the orchestrator from watching a PR with an active owner. Owners still
write to it only about a blocker. R19.2, R19.4 and R19.5 stay as they are in
`goals/agent-pool-doctrine/history/2026-12-25-owners-merge.md`. PRs of one goal still merge one at a time, and the
siblings merge `main` in between (B4 of 2026-11-05).

He made two more choices in the same round. They take effect with beep-effect's merge queue, which the engineering
alignment goal carries out and records:

- "Wait for the review (Recommended)": a PR may enter the queue once Greptile has reviewed its latest push, or after 20
  minutes when no review comes. Until the queue runs, the 20-minute window stays.
- "Queue only, no stacks (Recommended)": stacked PRs stay ended.
