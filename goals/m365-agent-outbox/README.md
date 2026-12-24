# M365 Agent Outbox

## Status

Lifecycle: `active`

Resumed on 2026-12-24 by operator approval; it is one of the five law goals that
survive the great deletion. Decision:
[`decisions/2026-12-24-resumed-tenant-mail-proof-done.md`](./decisions/2026-12-24-resumed-tenant-mail-proof-done.md).

Source: [`ops/manifest.json`](./ops/manifest.json)

## Mission

Give agent sessions a firm-owned Microsoft 365 route that drafts mail, sends it with attachments, and writes calendar events, with every send explicit and audited.

## Launch

Use this command for execution-capable sessions:

```text
/goal follow the instructions in goals/m365-agent-outbox/GOAL.md
```

`GOAL.md` is the compact launcher. `SPEC.md` remains the normative contract.

## Read This First

1. [`GOAL.md`](./GOAL.md) - compact `/goal` launcher.
2. [`SPEC.md`](./SPEC.md) - normative source of truth.
3. [`PLAN.md`](./PLAN.md) - active execution plan.
4. [`ops/manifest.json`](./ops/manifest.json) - machine-readable routing.
5. [`research/`](./research/) - supporting research, if present.
6. [`history/`](./history/) - evidence and closeouts, if present.

## Current Phase

P1 Implement. Slices 0, 1 and 2 are merged (#1454, #1471 as `fa90e642f1`) and
the live smoke passed on the firm tenant. Slice 3 lands in two PRs: the driver
verbs for reply, reply-all and forward drafts and for draft update, then the two
outbox tools built on them. After slice 3: the read-only server's removal once
the practice gateway is deleted, outbox coverage, the closeout reflection and
the flip to `completed-retained`.

Agent sending stays closed and the D-28 reconciliation is retired (D-29,
[`decisions/2026-12-24-send-stays-closed-d28-retired.md`](./decisions/2026-12-24-send-stays-closed-d28-retired.md)).
Since #1728 `m365_outbox_send_draft` runs every check and then refuses; the
attorney sends prepared drafts in Outlook.

## Latest Evidence

- 2026-10-06: packet and registration runbook (slice 0).
- 2026-10-06: slices 1 and 2 merged as #1471 (`fa90e642f1`) after two review
  rounds; `bun run beep quality package-verify` passed for `@beep/m365` and
  `@beep/m365-mcp`.
- 2026-10-06: live smoke passed on the firm tenant, read, write and one
  self-send (`history/2026-10-06-live-smoke.md`).

## Notes

- The operator-attended registration is
  `docs/runbooks/m365-agent-outbox-registration.md`; it goes to the operator
  through the orchestrator session in one sitting with workstream A's.
- The claude.ai Microsoft 365 connector cannot attach files even with its
  write scopes; do not plan around it for attachments.

Research intake: [unknown send-outcome correction](research/RESEARCH-CORPUS-2026-10.md)
from [research-corpus-synthesis](../../explorations/research-corpus-synthesis/README.md),
with SPEC D-28 and a fixture-phase checkpoint. Lifecycle is unchanged.
