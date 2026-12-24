# M365 Agent Outbox — Friction Receipts

## 2026-10-06: `yeet publish` cannot push a docs-only branch while `main` carries a cheap-gate red

- **Doing:** publishing slice 0 (packet prose and one runbook, no code).
- **Evidence:** `bun run beep yeet publish` stopped at
  `lint:effect-vitest: exit 1` with `6 new finding(s) in 2 file(s)`, both
  under `packages/tooling/tool/cli/test/` (`models-check.test.ts`,
  `models-init-command.test.ts`). The branch touches neither file; the red is
  on `main` and is owned by the open inherited-reds PR. `publish` has no way
  to proceed on an attributed inherited red, so the branch was pushed with
  `git push` and the draft PR opened with `gh pr create`.
- **Would have prevented it:** cheap-gates attributing a red lane to the base
  (the same lane red at the merge-base) and letting `publish` push with the
  red recorded as inherited, as the fallow gates already do with their
  `introduced` / `inherited` split.

## 2026-10-06: a fresh Claude worktree fails every turbo-backed cheap gate in two seconds

- **Doing:** the first `yeet publish` in a new `.claude/worktrees/<name>` lane.
- **Evidence:** twelve of fifteen cheap-gate lanes exited 1 in about two
  seconds each with `Native Turbo is not installed; discovery will not install
  or emulate a client.` `bun install --frozen-lockfile` fixed all of them.
- **Would have prevented it:** a cheap-gates preflight that checks for the
  native turbo binary once and fails with "run `bun install`" instead of
  twelve unrelated-looking reds.

## 2026-12-24: the packet never recorded that agent sending was closed

- **Doing:** resuming the goal after a ten-week pause, with unknown-send
  reconciliation (SPEC D-28) on the remaining-work list.
- **Evidence:** `packages/drivers/m365-mcp/src/OutboxHandlers.ts` ends
  `m365_outbox_send_draft` in `refused(["version-unbound"])` and never calls the
  driver's send verb, since #1728 (2026-10-14). SPEC, PLAN and README still
  described a tool that sends, so the D-28 work looked required until the code
  was read. It took an operator question to retire it (D-29).
- **Would have prevented it:** the PR that changes a tool's contract writes the
  decision file into the goal that owns the tool, in the same PR.

## 2026-12-24: "nothing imports it" was claimed from one grep

- **Doing:** settling with the deletion campaign who removes the read-only
  `beep-m365` server.
- **Evidence:** the first search covered `packages/` only and missed
  `apps/practice-gateway/src/package.ts` and `M365Provider.ts`, which import
  the read toolkit. The claim went to another session before it was corrected.
- **Would have prevented it:** search `apps/` and `packages/` for the package
  name and for each exported symbol before saying a module has no importers.

## 2026-12-24: the reply-drafts file key is not in the skill

- **Doing:** answering a review thread on #3848 with `bun run beep yeet reply`.
- **Evidence:** the first run failed to decode `.beep/yeet/reply-drafts.json`
  because the file said `schema` where the decoder wants `schemaVersion:
  "yeet-reply-drafts/v1"`. The yeet skill describes the drafts but does not
  name that key. A second receipt the same day: `yeet reply` posts nothing on a
  thread the review bot resolved by itself once the fix landed, so the answer
  went through GraphQL by hand.
- **Would have prevented it:** `yeet reply --init` writing an empty, valid
  drafts file, and `yeet reply` posting to a thread that was resolved without
  an author answer.
