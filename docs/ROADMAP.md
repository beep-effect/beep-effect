# Roadmap

Freshness: 2026-12-24.

## What this file is

This is the only place that orders work across goals. It names what runs now,
what waits, and what each waiting goal needs before it resumes. It holds no
lifecycle status:

- `goals/<slug>/ops/manifest.json` holds a goal's status and phases.
  `bun run beep goals index` renders the local table.
- `explorations/<slug>/ops/manifest.json`, or its event stream once it has one,
  holds an exploration's stage. `bun run beep explore atlas` renders the local
  map.

A priority change lands here by pull request, together with the
`bun run beep goals set-status` change it implies.

## Focus

This repository runs the back office of one law practice. The attorney works in
Outlook, Box and Claude. Behind them stand one always-on practice service and one
Claude Desktop extension. Work ranks by how directly it helps that practice
today.

## Now

### [`great-deletion`](../goals/great-deletion/README.md)

It removes everything that the practice, the two public sites and the remaining
tooling do not need, so checks run faster and agents work in a smaller tree. It
comes first because every other goal pays for the code that is still here.

The phases run in this order:

1. P1 Prepare, then P2 Bulk files and P3 Easy code.
2. P5 Legal engines, before P4 Database packages. Once the legal engines are
   gone, almost nothing uses the shared tables, so P4 deletes them instead of
   rewriting them.
3. P6 CLI first cut, P7 CLI core, then P8 Parsers. The CLI is the main user of
   the parsers.
4. P9 New layout. The surviving law code moves to `kernel`, `matters`, `intake`
   and `patents`.
5. P10 Close.

Docket intake restarts only after the operator approves the deadlines its dry run
found. Nothing is written to the attorney's calendar before that.

### [`ci-under-five-minutes`](../goals/ci-under-five-minutes/README.md)

It brings every CI job under five minutes of runner time without weakening a
check. The great deletion removes the citation, lab, Storybook, Nix and desktop
jobs, so this goal leaves those alone. Its folder is deleted when it is done.

### [`design-figure-review-loop`](../goals/design-figure-review-loop/README.md)

It answers the attorney's review of the design figures and gives `beep drawings`
a review loop beside sign-off. Its next step depends on his answers.

## Paused

Nobody works on these. When a goal's condition holds, resume it with
`bun run beep goals set-status <slug> active` and move its row to Now in the same
pull request.

| Goal | What it delivers | What it waits for |
| --- | --- | --- |
| [`law-docketing-patent-spine`](../goals/law-docketing-patent-spine/README.md) | An attorney-approved deadline from official patent evidence, with a one-way Outlook reminder. | A lane to start it. Its first version is accepted only after the reliability goal proves its alert and recovery path. |
| [`law-docketing-reliability`](../goals/law-docketing-reliability/README.md) | Deadline reminders that cannot fail silently: escalation, acknowledgment, recovery, and an alert that works with the desktop off. | The records contract from the patent spine. |
| [`practice-mail-backfill`](../goals/practice-mail-backfill/README.md) | Decades of past mail, searchable in the attorney's Outlook. | The operator, because its first steps cost licensing money. |
| [`oppold-corpus-salvage-restoration`](../goals/oppold-corpus-salvage-restoration/README.md) | Restored mail, reconciled recycle volumes and converted legacy documents in the practice archive. | An answer to its execution-identity question. |

The two docketing goals become one deadlines goal. Both stay until that goal
exists.

## Closed Goals That Stay

When a goal's closeout is verified, its folder is deleted, and git history keeps
it. These closed goals stay because something still reads them:

| Goal | What reads it |
| --- | --- |
| [`agent-pool-doctrine`](../goals/agent-pool-doctrine/README.md) | `bun run beep models` projects its "Asking Benjamin" block into the agent guides, and `AGENTS.md` links its rulings. |
| [`m365-agent-outbox`](../goals/m365-agent-outbox/README.md) | The outbox server's package names its `SPEC.md` as the contract for what the server may do. The great deletion follows its ruling on which parts of that package go. |

## Explorations

| Exploration | Question |
| --- | --- |
| [`beep-mode`](../explorations/beep-mode/README.md) | One agent working mode that behaves the same in every harness. |
| [`grok-bot-automation`](../explorations/grok-bot-automation/README.md) | Hosted judgment by the Grok Bot, with proof run locally. |

Explore and shape at any time. Create a goal only when someone will start it.

## Rules

- A new goal adds its row here in the same pull request.
- A goal's row goes in the pull request that deletes its folder.
- A goal has at most three open pull requests at a time (operator 2026-11-05).
- Red CI on `main`, security findings, real bugs and dependency security updates
  are always allowed, whatever else runs.
