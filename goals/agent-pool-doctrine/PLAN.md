# Agent Pool Doctrine Plan

## Status

Status: `completed-retained`

[PR #3784](https://github.com/beep-effect/beep-effect/pull/3784) records the final status
and the [closeout reflection](./history/reflections/2026-12-21-codex.md).

The admission work merged in #1162. The R15 instruction update merged in #3738 and the
R16 routing update merged in #3775. The [acceptance review](./history/2026-12-21-acceptance.md)
separates workstation adoption from checks on a worker with an older manifest.

## Phases

- **P0 Research, complete.** The exploration measured the available CLI surfaces,
  sandbox restrictions, hooks and Codex meter.
- **P1 Implement, complete.** The Cursor deny list, shell hooks and pulse event
  decoder shipped with the runbook. R16 supersedes the original routing order.
- **P2 Verify, complete.** The admission transcript records zero git commands and
  16 pulse rows. The API checks and hook tests pass. The marked instructions
  match the revision verified on the workstation.
- **P3 Publish, complete.** [PR #3781](https://github.com/beep-effect/beep-effect/pull/3781)
  merged the acceptance evidence and initial reflection.
- **P4 Close, complete.** The final PR binds the status and reflection. The completion
  receipt checks the merged head against hosted evidence.

## P4 Closeout Checklist

- [x] Reflection at `history/reflections/<date>-<agent>.md`; `bun run beep lint reflection-artifacts`.
- [x] `bun run beep goals set-status agent-pool-doctrine completed-retained` in the final PR.
- [x] Check the picker dependency. Its [November 13 pause](../agent-pool-picker/README.md)
  stays in force until the picker is picked up after this goal ships.
- [x] Verify the archived exploration link and run `bun run beep explore atlas --check`.
  The generated archive stub already points to the full packet.

## Execution Notes

- Cursor's sandbox write-protects `.cursor/*.json`, `.claude/*.json`, `.git/hooks/**`: lanes author
  docs, Fable authors config.
- The permission protocol: the adapter must print `{"permission":"allow"}` on permission events.

## Verification Commands

```sh
bun run beep quality package-verify @beep/repo-ai-metrics --quick
jq . .cursor/hooks.json .cursor/cli.json goals/agent-pool-doctrine/ops/manifest.json
git diff --check -- AGENTS.md docs/runbooks/agent-pools.md .cursor
test "$(wc -m < goals/agent-pool-doctrine/GOAL.md)" -le 4000
```
