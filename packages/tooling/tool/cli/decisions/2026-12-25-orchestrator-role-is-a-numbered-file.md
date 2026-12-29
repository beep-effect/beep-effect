---
title: The orchestrator role is a numbered file on the workstation
date: 2026-12-25
reversal: Delete src/commands/Orchestrator and its registration, and note the role with beep session note.
governs:
  - src/commands/Orchestrator/Orchestrator.command.ts#orchestratorCommand
enforcedBy:
  - test/orchestrator.test.ts#lets exactly one change through when $what
  - test/orchestrator.test.ts#does not take the role for free when its record $what
---

`beep orchestrator who|claim|release|handover` follows `Role.rules.ts`, `RoleStore.service.ts` and `Orchestrator.command.ts` in `packages/tooling/tool/cli/src/commands/Orchestrator/` of inventory-import at commit `645104108d4df5623f4e53d13022d4aa24ad9785`. They were rewritten into one file.

Each change creates the next numbered file and refuses when that file exists, so two sessions never hold the role at once. `session note --role orchestrator` cannot promise that and has no release and no handover.

There is no lease. A holder that is gone is replaced by name with `claim --replace <id>`, so nobody loses the role by being slow, and `renew` is not needed. The role is for one workstation.

Rejected: the original's git ref on `origin`, because it would publish session ids in a public repository.
