---
title: The pr commands keep Yeet's rules in the shape of inventory-import
date: 2026-12-25
reversal: Delete src/commands/Pr/Pr.command.ts and its registration, and go on with the yeet commands.
governs:
  - src/commands/Pr/Pr.command.ts#prCommand
  - src/commands/Pr/Ready.command.ts#readyCommand
enforcedBy:
  - test/pr-ready.test.ts#writes nothing when $when
  - test/pr-reply.test.ts#posts nothing when GitHub gives only a part of the threads
---

`beep pr open|body|ready|threads|reply` stand beside `yeet`, which stays as it is. Their shape follows inventory-import at commit `645104108d4df5623f4e53d13022d4aa24ad9785`. No file was copied unchanged. From its `packages/tooling/tool/cli/src/commands/Pr/`, `Pr.command.ts` and `Pr.task.ts` became `Open.command.ts` and `Body.command.ts`, `GitHub.service.ts` became `Gh.ts`, and `Provenance.rules.ts` became `internal/BodyFooter.ts`.

The rules are this repository's own, and its footer markers stay, so no open pull request gets a second footer. `internal/ReviewThreadState.ts` moved here from Yeet, which now imports it. These rules differ from Yeet's:

- `pr ready` refuses on every waiting thread, also one that only the author wrote. The label `owner-merge-hold` stops a merge now.
- A reply that is still the newest word on a thread, bots left out, is not posted again, and a reply file must name the thread id.
- A pull request that changes only documents gets `ready-for-heavy` too.

Rejected: sessions, branch and workspace in the footer, because nothing reads them and the repository is public. Receipts, drafts, stacks and a monitor, by the owner's answers.
