# @beep/infra-ci-runners

The `CiRunners` Alchemy stack: the self-hosted GitHub Actions runner fleet,
built beside the former Pulumi `beep-ci-runners/production` fleet under new
names. Production now runs in the `primary` phase.

## Design

Order: schema and typed configuration, then the guards, then the resources.

### Configuration (`src/Config.ts`, `src/Credentials.ts`, `src/Names.ts`)

`CiRunnersConfig` is one `S.Opaque` struct per stage, decoded before any
resource: the guarded account and region, the phase (`overlap` beside the live
fleet, `primary` after the workflow move), the Spot quota and the live-fleet
reserve, the network (VPC `10.89.0.0/16`, five public `/20` subnets), the
runner image (pinned baked AL2023 AMI, 100 GB gp3 `/dev/xvda`), the two pools
(live instance types, live caps, small overlap caps, new labels, the live org
runner groups) and the reaper TTL. The schema refuses a stage whose worst-case
Spot vCPU plus the reserve exceeds the quota.

| Stage | Phase | Heavy cap | Overflow cap | Runner type | Allowed repositories | App credentials |
| --- | --- | --- | --- | --- | --- | --- |
| `prod` | `primary` | 5 | 48 | Org | `beep-effect/beep-effect` | `CI_RUNNERS_GITHUB_*` from the `ci-runners-prod` environment |
| `prod` during cutover rollback | `overlap` | 1 | 2 | Org | `beep-effect/beep-effect` | `CI_RUNNERS_GITHUB_*` from the `ci-runners-prod` environment |
| `dev-$USER` | `overlap` | 0 | 0 | Repo | none | placeholders |
| `dev-$USER` with `CI_RUNNERS_REHEARSAL_REPOSITORY` | refused during the overlap (deferred) | 1 | 1 | Repo | the sandbox repository | `CI_RUNNERS_GITHUB_*` through `op run` |

In `primary`, five heavy runners at up to 16 vCPU and 48 overflow runners at
8 vCPU commit at most 464 of the 512 Spot vCPU. The quota allows up to eight
heavy runners while the overflow cap stays at 48.

Every physical name derives from the stage (`beep-fleet-<stage>`), and a guard
refuses any name that overlaps the live fleet's (`beep-ci`, `beep-ovf`,
`/github-action-runners`).

### Resources (`src/CiRunners.ts`)

| Area | Resources | Pinned production names |
| --- | --- | --- |
| Network (`src/Network.ts`) | VPC, empty default security group, internet gateway, route table and default route, 5 subnets and associations, zero-ingress runner security group (egress 443, 80, 53 TCP/UDP, 123 UDP), VPC flow logs, log group, flow-logs role | `beep-fleet-prod-vpc`, `beep-fleet-prod-runner`, `/beep-fleet/prod/vpc-flow-logs`, `beep-fleet-prod-flow-logs` |
| Runner IAM | IMDS-disable managed policy, runner permissions boundary | `beep-fleet-prod-runner-imds-disable`, `beep-fleet-prod-runner-boundary` |
| Fleet (`RunnerFleet` from `@beep/alchemy-github-runners`) | KMS key and alias, three App SecureString parameters, binaries bucket, one webhook function URL for both pools, per pool a launch template, runner role, instance profile, build and job-retry queues, scale-up, job-retry and scale-down functions; termination watcher, SSM housekeeper, binaries syncer, `RunnerSweep` | `alias/beep-fleet-prod-github-app`, `/beep-fleet/prod/...`; every function, queue, runner role, instance profile, launch template, rule and the bucket under `beep-fleet-prod-` (`namePrefix`); Lambda execution roles generated |
| Reaper (`src/Reaper.ts`) | Effect Lambda, five-minute schedule, invoke permission | `beep-fleet-prod-reaper` |

Runners run the live post-install (`src/RunnerBootstrap.ts`): the toolbelt
fallback, the per-job IMDS hook and the IMDS boundary shim that disables IMDS
before the runner starts and powers the instance off when it exits.

### Guards (`src/Guards.ts`)

`prod` refuses to plan or deploy outside CI (`CI=true`); every stage refuses
another account or region (`requireDeployTarget` from
`@beep/alchemy-aws-extras`) and names that overlap the live fleet.

### Pre-deploy gate and checked deploy (`plan-check.ts`, `src/PlanCheck.ts`, `src/CheckedDeploy.ts`)

Refuses any replace, delete or orphan, any destructive binding change, any
resource outside the stack, any stack action and any plan-log line it cannot
read. The deploy applies only the plan the check saved: a re-plan that differs
is refused before any write. See the runbook.

### Reading a checked plan

Compare the ordered resource and stack action rows before investigating a
digest mismatch. The log includes the rows even when the gate refuses the
plan. A binding belongs to the preceding resource. The summary counts must
agree with the rows, so a truncated log cannot pass as a complete plan.

The digest distinguishes timeouts in milliseconds because Alchemy displays
durations as opaque values. It includes the starting state as well as the
requested properties. For example, changing retention from 7 to 30 days
and changing it from 90 to 30 days require different approvals. For an
interrupted update, compare against the last applied properties under
`old.props` when available. Unresolved outputs cannot establish a change.

The check fingerprints declared secrets from properties and bindings with
the saved plan salt. Each secret-bearing resource includes the full plan's
secret material in its fingerprint so an App ID is never checked in isolation.
Bundle changes also require a clean source tree because Alchemy omits the
bundle hash from its plan.

Bootstrap step 1a excludes the default security group. A first create takes
create bindings, a finished resource takes unchanged bindings, and a resumed
create can also encounter bindings saved by the failed attempt. Only a
mapping replacement whose previous generation never existed counts as a
resumed create. Step 1b permits adoption of the VPC's default group after
the deploy role has been scoped to that VPC.

### Fleet isolation and teardown

- A stage slug must keep both pinned and generated names distinct. For
  example, a personal slug ending in `-prod` can match the generated role
  pattern for production. Every fleet role carries its stage boundary.
- The mapping policy checks fleet function targets and ownership tags.
  Retargeting can change a mapping's destination. Keep the explicit ARN
  denies for the former fleets independent of tags and check mappings by
  target during cutover. The six entries cover job retry, scale-up and
  deregistration retry for each of the two former pools.
- Key creation needs tagging before a specific key ARN is known. Restrict
  those tags to the stack's ownership keys and values. Parameter encryption
  and decryption require SSM and a fleet parameter ARN in the encryption context.
- Scale-up applies caps per distinct owner, by organization for Org runners
  and by repository for Repo runners. Include that multiplier when reviewing
  quota. Each subnet belongs to a distinct availability zone, which also
  keeps subnet identities stable if the configuration is reordered.
- The runner reads its one-use configuration before the entrypoint disables
  instance metadata. The job-start hook adds a user-specific firewall rule
  before job steps run. Keep the privileged installers root-owned and
  non-writable by the runner, and run post-install snippets in subshells
  because the bootstrap script embeds them directly.
- The reaper lists environments serially to share EC2 request capacity
  with scale-up. During destruction, the sweep must finish before route
  associations and the default route disappear.

## Commands

Personal-stage plan (read-only, no credentials needed):

```sh
eval "$(aws configure export-credentials --profile elpresidank-vault --format env)"
export AWS_REGION=us-east-1
cd packages/tooling/infra/ci-runners
bunx alchemy plan --stage "dev-$USER" --env-file /dev/null
```

Expect 66 creates and 9 binding changes. `prod` is planned and deployed only
by the deploy workflow.

## Development

```bash
bun run check
bun run test
bun run lint:fix
```

Tests run the whole stack on `@alchemy.run/test` with in-memory state and
recording fake providers (`test/support/Fakes.ts`); the destroy test checks
that the runner sweep runs before any network object, launch template or
scale-up function is deleted.

## License

MIT. The fleet composite ports github-aws-runners/terraform-aws-github-runner
v7.10.1 (MIT); see `@beep/alchemy-github-runners`.
