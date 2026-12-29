# Workstation timers and agent runs

The workstation operations repository supplies the reference refresh and cleanup
units. The reference list is part of `machine-tools`. Agents may run
`machine-tools refs plan` or `machine-tools refs provision --checkout .` as
described in the [reference workspace runbook](reference-workspace.md).
Only the operator runs `machine-tools refs refresh`.

The cleanup timers run `agent-temp-clean tmp`, `agent-temp-clean claude`,
`agent-temp-clean caches` and `agent-temp-clean checkouts`. Each command
previews changes unless given `--apply`.

## Related

- `standards/git-worktrees.md` — worktree retirement.
