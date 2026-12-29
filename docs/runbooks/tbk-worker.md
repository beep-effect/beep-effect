# tbk-worker operation

`tbk-worker` is a KVM guest on the Rocket Pool staking host `tbk-ubuntu`. The
staking services come first: the guest gives up its resources, or stops, when
the host needs them. This runbook does not allow a larger allocation, another
network peer or another credential scope. Each of those needs a decision by
Benjamin.

The short profile of every worker host is in
`.claude/skills/remote-development-agents/references/hosts.md`. How the guest
runs T3 Code is in [T3 Code fleet](t3code-fleet.md).

## Connect

From DankStation:

```sh
ssh-tbk-worker
```

This logs in as `worker`, with a hardware touch, no forwarded SSH agent and no
sudo. The checkout is `$HOME/YeeBois/projects/beep-effect`. Node and Bun follow
that checkout's pins.

Use `ssh-tbk-worker --admin -tt` only for guest administration. It selects the
separate `tbkadmin` account and forwards only the guest-specific YubiKey
identity; sudo asks for another touch. Never forward the host or fleet agent
into the guest. End the administrative shell when maintenance is complete.

The guest can reach the public internet and answer incoming connections. It
cannot open connections to the host, the LAN, private networks or other tailnet
machines. The one exception is the DankStation mirror that serves the T3 Code
build. On the tailnet, only DankStation may open SSH to the guest or reach its
T3 route. Development services bind to guest loopback; use an explicit SSH
local port forward when you need one. Funnel, subnet routes and exit-node use
are off.

## Start and inspect from the host

```sh
ssh-tbk-ubuntu --admin -tt
sudo -i
cat /run/tbk-worker/health.json
/usr/local/libexec/tbk-worker-guard snapshot
virsh domstate tbk-worker
/usr/local/sbin/tbk-worker-start
```

Startup is manual after a host reboot. The start helper checks the resource and
network boundaries, fresh healthy readings, 60 consecutive healthy seconds,
48 GiB available host memory, running guard and network services, and that no
protective stop is latched. A direct `virsh start` cannot get around it: every
start needs a single-use permit from the helper.

The guard checks execution and consensus synchronization, fresh chain heads and
the full configured set of active validators. It also requires at least 16 GiB
available host memory, host memory full pressure at most 1%, host I/O full
pressure at most 10%, and filesystem headroom. Pressure values are the kernel's
ten-second averages. It answers trouble in this order:

1. Under pressure it moves the guest from the FULL profile to the THROTTLE
   profile (limits below). After five clear minutes it returns to FULL.
2. It stops the guest only for a boundary failure that lasts 30 seconds, or for
   a host failure or missing readings that last 90 seconds. Loss of the guard
   also stops the guest.

A stop asks the guest to shut down, waits 60 seconds, then forces it off. A
forced stop can lose running work. The guard never restarts or reconfigures the
staking services, and it never restarts the guest.

## Respond to a protective stop

1. Leave the guest off. Read `/var/lib/tbk-worker/protective-stop.json`, the
   current health file and `journalctl -u tbk-worker-guard.service`.
2. Check Rocket Pool activity and synchronization, available memory, filesystem
   headroom, kernel storage errors and the exact recorded failure. Compare
   `/proc/pressure/io` with the pressure of the worker and staking-container
   cgroups. Whole-host pressure alone does not say which workload waited.
3. Inspect interrupted work before you retry it. Keep successful receipts, and
   do not repeat an installation or disk operation whose result is unknown.
4. Write the investigation and the recovery plan in a root-only receipt. The
   operator then releases the latch by archiving it. Never delete the latch to
   make startup pass.
5. Use the guarded start command. Keep the limits and thresholds unless the
   operator decides to change them. Begin with one job at a time and watch it.

## Resource limits

| Limit | Value |
| --- | --- |
| CPU | 12 vCPUs pinned to six physical host cores. The host can still use those cores. |
| Memory | 48 GiB guest RAM; `tbk.slice` `MemoryMax` 52G; no host swap, no ballooning. |
| Disk | A preallocated 512 GiB volume on its own SATA allocation. |
| FULL profile | 12 vCPUs, 300 MiB/s, 20 000 IOPS |
| THROTTLE profile | 4 vCPUs, 100 MiB/s, 5 000 IOPS |
| All T3 agent sessions in the guest together | 10 CPUs, from the [host budget](t3code-fleet.md#host-budget) |

The old system volume and the staking, backup and ZFS storage on the host do not
belong to the guest. Leave them alone.

## Workload rules

- Run one substantive build, install or reference job at a time. Parallel
  workloads are not qualified on this host.
- Use finite systemd jobs with explicit CPU and memory limits and
  `UnsetEnvironment=SSH_AUTH_SOCK`.
- Graft uses its installed bounded wrapper and the shared slice. A structural
  index does not authorize `--deep`, an unbounded refresh or a new scheduled job.
- Rootless Docker belongs to `worker`; the root Docker and containerd services
  are masked. The user Docker and coding-proxy services must have no SSH agent
  and no `OP_*` credential in their environment.

## Credentials

Run `op-doctor` for the account's identity, vaults, permissions, `PATH` and read
checks. It prints status only. Do not use a desktop sign-in to repair an agent
secret failure, and do not widen vault access to make a workstation diagnostic
pass.

- **1Password.** The guest has its own service account with read-only access to
  `BEEP_SECRETS` and `tbk-worker-development`, and no other vault. Every job
  that runs as `worker` can read every item in both vaults, and those
  credentials keep their upstream powers. Use only what the task authorizes.
  Unrelated use, cloud sign-ins, deployment and privileged administration stay
  off limits. To reduce the access, revoke the guest's service account or
  replace it with one that has a narrower grant.
- **GitHub in the shell.** The token covers the beep-effect repository only:
  Contents, Issues and Pull requests read/write, Actions and Metadata read-only.
  The `gh` wrapper and the HTTPS Git helper read it from the vault for each
  operation, and the helper refuses other repositories. Rotate the vault item from the workstation
  through the `op` on `PATH`, with the new value on stdin, before it expires.
  The guest keeps the same reference and its read-only scope.
- **GitHub in T3 Code.** T3's own GitHub features (pull request reads, checks,
  comments and merges) use a different, wider token: the shared T3 Code token in
  `BEEP_SECRETS`, set by reference in the guest's T3 settings. It is not
  limited to beep-effect. Benjamin chose this on 2026-12-24. The limit above still
  covers `gh` and Git in the guest.
- **Coding providers.** Native provider sign-ins are separate from the loopback
  coding proxy. An installed CLI, a running proxy or a model list does not prove
  that inference works; make one bounded call. Never copy the sign-in files of
  another host. Do not buy usage or change the model to get past a quota.

Cursor's CLI needs the root-owned AppArmor profile
`tbk-cursor-sandbox-agent-cli` for its sandbox helper. AppArmor stays active and
the system-wide user-namespace restriction stays on. If a Cursor update breaks
the sandbox, read the exact denial and fix the profile; do not switch AppArmor
or the restriction off.

## Reversal and recovery

For a planned stop, run `virsh shutdown tbk-worker --mode agent,acpi` in the
authenticated host shell and check that `virsh domstate` becomes `shut off`.
Investigate a guest that does not answer before you choose a forced stop.

A stopped guest uses no development resources and changes nothing in the staking
services. Keep the disk, the saved definitions and the root-only bootstrap
backups until the operator decides on retention. Do not remove its logical
volume, reformat the SATA disk or delete old system, backup or ZFS data to clean
up.

To retire the guest, also revoke its GitHub token and its 1Password service
account, remove its Tailscale node and grants, and retire its guest-only SSH
identity. Stopping the guest revokes none of them. Restore authentication or
firewall definitions from the saved copies only after you know which part failed.
