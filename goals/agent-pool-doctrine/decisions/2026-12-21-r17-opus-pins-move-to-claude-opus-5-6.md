---
title: "R17: Opus pins move to claude-opus-5-6"
date: 2026-12-21
reversal: "Restore claude-opus-5-5 in Models.seed.ts and the workstation manifest, then re-project with beep models"
---

Benjamin directed the move from Opus 5.5 to Opus 5.6 for every default. Roles, order and efforts are unchanged.
`junie.volume` stays on `claude-opus-5-5` because Junie 26.12.2 rejects the new id. The bare 5.5 id therefore
stays out of the global superseded list and is recorded per binding.
The R17 record, `goals/agent-pool-doctrine/history/2026-12-21-opus-5-6.md`, holds the rulings and evidence.
