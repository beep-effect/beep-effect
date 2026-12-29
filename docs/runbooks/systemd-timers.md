# Workstation timers and agent runs

The workstation operations repository supplies the reference refresh and cleanup
units. The reference list is part of `machine-tools`. Agents may run
`machine-tools refs plan` or `machine-tools refs provision --checkout .` as
described in the [reference workspace runbook](reference-workspace.md).
Only the operator runs `machine-tools refs refresh`.

The cleanup timers run `agent-temp-clean tmp`, `agent-temp-clean claude`,
`agent-temp-clean caches` and `agent-temp-clean checkouts`. Each command
previews changes unless given `--apply`.

## Agent run slice

Admitted heavy runs join `agent-runs.slice` (`agent-run-<ticket>.scope`, and
detached `beep-proof-<jobId>.service` proofs). Without installed units systemd
creates a transient slice with default accounting. The slice unit and its
systemd-oomd drop-in are rendered by the quality scheduler:

```sh
bun run beep quality scheduler slice            # print both unit files
bun run beep quality scheduler slice --install  # write ~/.config/systemd/user/agent-runs.slice{,.d/50-oomd.conf}
systemctl --user daemon-reload                  # the command never reloads systemd itself
```

The slice carries the workstation heavy budget (`MemoryHigh=48G`,
`MemoryMax=60G`, `MemorySwapMax=8G`) and the drop-in the pressure policy
(`ManagedOOMMemoryPressure=kill` at 50%).

## Related

- `standards/git-worktrees.md` — lane retirement, including `yeet sweep --retire`.
