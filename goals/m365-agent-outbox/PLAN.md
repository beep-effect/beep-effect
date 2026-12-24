# M365 Agent Outbox Plan

## Status

Status: `completed-retained`

## Phases

| Phase | Status | Goal | Exit criteria |
| --- | --- | --- | --- |
| P0 Research | complete | Compare the connector route with a firm-owned route and ground the design in workstream A's lane. | `SPEC.md` recommendation, relation table and Decision Log are written. |
| P1 Implement | complete | Build the slices below. | Acceptance criteria are met. |
| P2 Verify | complete | Package handoffs, property tests, live smoke after registration. | Verification is green or blockers are documented. |
| P3 Yeet: PR to mergeable | complete | Publish each slice through yeet and drive it to mergeable. | Each PR is merge-ready; zero unresolved review threads. |
| P4 Close | complete | Write the closeout reflection and flip packet state. | Packet status and evidence are updated; a closeout reflection exists. |

## Slices

Slices 1 and 2 ship as one PR: slice 2 is the only caller of slice 1, both
wait on the same upstream merge, and one PR costs one hosted run instead of
two. Slice 0 and slice 3 are their own PRs.

| Slice | Content | Surfaces | Depends on |
| --- | --- | --- | --- |
| 0 | This packet and the registration runbook. | `goals/m365-agent-outbox`, `docs/runbooks` | Nothing |
| 1 | `@beep/m365` mail-outbound verbs: create draft, add attachment (single request and upload session), get draft with `bccRecipients`, send draft, delete draft. Fixture tests. | `packages/drivers/m365`, `packages/drivers/m365-mcp` (test stubs) | Workstream A's slice 1 (`feat/m365-write-lane`) merged to `main` |
| 2 | The outbox server: tool schemas, send guard, attachment source, audit log, handlers, server layer, `bin-outbox.ts`, `.mcp.json` entry, conformance and guard tests, the credential-gated live smoke. | `packages/drivers/m365-mcp`, `.mcp.json` | Slice 1 |
| 3 | Reply, reply-all and forward drafts; draft update; tests that raise the `@beep/m365-mcp` coverage rows recorded as a baseline in #1471. Merged as #3848 (driver verbs), #3855 (outbox tools) and #3859 (coverage). | `packages/drivers/m365`, `packages/drivers/m365-mcp` | Slice 2 live (done: #1471, live smoke) |

Slice 1 is developed on a branch cut from workstream A's commit and merges
`main` once after A's PR lands. It is not published as a stacked PR: a stacked
PR gets no hosted CI until it is retargeted.

## Operator-Attended Steps

Routed through the orchestrator session as one sitting with workstream A's
registration, never asked in chat:

1. `docs/runbooks/m365-agent-outbox-registration.md`, steps 1 to 6: the
   `beep-agent-outbox` registration, its 1Password fields and its three
   mailbox-scoped Exchange role assignments.
2. Step 7 of the same runbook (optional): the claude.ai connector's write
   consent and the Blocked setting on its send tools.
3. Step 8 (optional, after slice 2 merges): the user-level MCP registration
   for sessions outside this repository.

## P4 Closeout Checklist

Before marking the packet closed (`status` to `completed-retained`):

1. Write a closeout reflection via the `/reflect` skill to
   `history/reflections/<YYYY-MM-DD>-<agent>.md`. Its YAML frontmatter must
   validate against `ReflectionFrontmatter`.
2. Run `bun run beep lint reflection-artifacts`.
3. Update `README.md` (status, latest evidence) and `ops/manifest.json` phase
   statuses and `initiative.status`.

## Execution Notes

- Preserve unrelated worktree changes.
- Keep `SPEC.md` normative; record every implementing decision in its
  Decision Log.
- Do not edit workstream A's verbs or schemas; add optional fields only.
- Fixtures contain no real mail. Evidence in `history/` carries ids, counts
  and hashes only.

## Verification Commands

```sh
test "$(wc -m < goals/m365-agent-outbox/GOAL.md)" -le 4000
jq . goals/m365-agent-outbox/ops/manifest.json
rg -n "m365-agent-outbox|GOAL.md|agentLaunchers|packetAnchorDocument" goals/m365-agent-outbox
git diff --check -- goals/m365-agent-outbox
```

## Research intake checkpoint (2026-10-06)

Retired on 2026-12-24 by D-29
(`decisions/2026-12-24-send-stays-closed-d28-retired.md`): no tool sends, so
there is no unknown send outcome to reconcile. The checkpoint asked for SPEC
D-28 and the bounded
[unknown-outcome matrix](research/RESEARCH-CORPUS-2026-10.md) before the
send/audit fixture phase closed; that work returns only if sending is reopened.
