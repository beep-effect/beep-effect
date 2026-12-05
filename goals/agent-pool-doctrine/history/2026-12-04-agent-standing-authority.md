# Agent standing authority, 2026-12-04

Benjamin settled R15 on 2026-12-04 in the inventory-import
`explorations/agent-autonomy` packet. Its twelve answered decisions and the
Brief's “The rule, in one place” record the choices. This ruling supersedes
R14.6 and the former use of the handoff directory in the CLI's portable home
convention. R14.1–R14.5 continue to govern how agents ask.

| Ruling | Decision | Rationale |
| --- | --- | --- |
| R15.1 | The workstation PATH `op` shim reads and writes its ten agent vaults. Agents create, edit and rotate there, passing values on stdin or generating them in 1Password. Each worker, runner, reviewer and security service keeps its own credential and delivery path. | Agents can finish a secret operation while keeping values out of arguments and transcripts. |
| R15.2 | Use API or CLI first. For browser sign-in, paste a password or one-time code with `op-clip`. If the remaining challenge requires Benjamin, name the blocking screen and use the native ask tool. | The agent does procedural sign-in work and hands up only the concrete challenge that remains. |
| R15.3 | Agents push feature branches, run their own dev servers, clean up their own merged worktrees, deploy outside production and change console settings within the goal. An agent merges its own green PR through Beep's existing gate. | The project gate and existing Quality Operator requirements govern what can merge. |
| R15.4 | Product and architecture decisions, a production release and a production data export require Benjamin. The hard stops cover payment methods and paid plans, deleting or archiving 1Password items or vaults, deleting repositories, databases or data-bearing resources, organization or account membership, and live-domain DNS or registrar records. | These actions stay with Benjamin even when a goal gives broad procedural authority. |

A successor ruling can change the scope. Apply it to the canonical block and
re-project with `bun run beep models apply --target asking-benjamin --write`.
