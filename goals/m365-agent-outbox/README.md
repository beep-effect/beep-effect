# M365 Agent Outbox

## Status

Lifecycle: `completed-retained`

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

Closed. Slices 0 to 3 are merged: #1454, #1471 (`fa90e642f1`), then slice 3 as
#3848 (driver verbs for reply, reply-all and forward drafts and for draft
update), #3855 (the two outbox tools built on them) and #3859 (outbox coverage).
The live smoke passed on the firm tenant.

The read-only `beep-m365` server in the same package is not this goal's to
remove. The great deletion removes it together with `apps/practice-gateway`,
its last importer; D-30
([`decisions/2026-12-24-d-30-the-read-only-server-leaves-with-the-practice-gateway-so-its-tool-list-criterion-is-retired.md`](./decisions/2026-12-24-d-30-the-read-only-server-leaves-with-the-practice-gateway-so-its-tool-list-criterion-is-retired.md))
lists exactly what goes and what stays.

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
- 2026-12-24: slice 3 merged as #3848 (`e592cfb9f8a`) and #3855
  (`e2af412db28`); outbox coverage as #3859 (`90ad56b344a`). All 13 required
  hosted checks passed on each head. No live draft or send was made; the tests
  use fixtures only.
- 2026-12-24: closeout reflection,
  `history/reflections/2026-12-24-claude.md`.

## Notes

- The operator-attended registration is
  `docs/runbooks/m365-agent-outbox-registration.md`; it goes to the operator
  through the orchestrator session in one sitting with workstream A's.
- The claude.ai Microsoft 365 connector cannot attach files even with its
  write scopes; do not plan around it for attachments.

Research intake: [unknown send-outcome correction](research/RESEARCH-CORPUS-2026-10.md)
from [research-corpus-synthesis](../../explorations/research-corpus-synthesis/README.md),
with SPEC D-28 and a fixture-phase checkpoint. D-29 retired both on 2026-12-24.
