# `@beep/repo-cli`

CLI tool for creating and managing packages in the beep-effect monorepo following Effect v4 standards.

## Requirements

- **TypeScript 5.9 or Newer**
- **Strict Type-Checking**
- **Bun 1.3.9 or Newer**

## Installation

This is a private workspace package. Use it via:

```bash
bunx @beep/repo-cli <command>
```

## Command Topology

`@beep/repo-cli` uses thresholded command topology. Tiny leaf commands can stay
flat while they have no schemas, services, renderers, or subcommands. Command
groups and role-bearing commands live in `commands/<Group>/`.

Canonical group roles:

- `<Group>.command.ts`: flags, arguments, `Command.make`, and adapter glue.
- `<Group>.schemas.ts`: command option, result, report, and manifest schemas.
- `<Group>.errors.ts`: one exported `<Group>CommandError` for command-boundary
  failures.
- `<Group>.service.ts`: `Context.Service` contract, constructor, and default
  live layer.
- `<Group>.render.ts`: pure human or JSON output rendering when output is
  non-trivial.
- `index.ts`: curated public facade for the command, public schemas/types,
  command error, and service contract.

Optional roles are earned by complexity. Prefer semantic names such as
`<Group>.paths.ts` or `<Group>.plan.ts`; do not add new
`<Group>.utils.ts` modules. Use
`<Group>.config.ts` only for typed runtime configuration backed by
`Config`/`ConfigProvider`, and add `<Group>.layer.ts` only for multiple or
non-trivial layer variants.

Command-owned private roles belong under `commands/<Group>/internal/`.
Package-wide shared CLI support belongs in `@beep/repo-cli-kit`
(`packages/tooling/library/repo-cli-kit`), not a package-local `foundation/`
directory. Keep command services free of final
terminal rendering: services return typed results/reports, command adapters
render output and choose process-visible failure semantics.

Public imports are explicit: use `@beep/repo-cli` or
`@beep/repo-cli/commands/<Group>`. Deep role files are private. Package tests
that need internal seams use source-only `@beep/repo-cli/test/<Group>` aliases;
those aliases are not package exports.

## Commands

### `create-package`

Create a new package or app workspace following repo topology rules.

```bash
bunx @beep/repo-cli create-package <name> [--type=library|tool]
bunx @beep/repo-cli create-package <name> --type=app --app-kind=nextjs
bunx @beep/repo-cli create-package <name> --type=app --app-kind=runtime-proof
```

`--type app` requires `--app-kind`. `nextjs` generates a framework
app without a public `@beep/<app>` TypeScript package API: no `src/index.ts`,
package exports or docgen. Use app-local `@/*`
imports for tests and internal modules. `runtime-proof` is the explicit
exception for app workspaces that intentionally prove runtime package contracts;
it keeps the package-like scaffold.

### `codegen`

Generate barrel file exports for a package.

```bash
bunx @beep/repo-cli codegen [package-dir]
```

### `quality package-verify`

Run package-local `beep:lint`, `beep:check`, and `beep:test` scripts in
parallel for a single workspace package. `--quick` runs lint and check only.
When no package argument is provided, the command uses the current Git working
tree to auto-detect exactly one changed package.

```bash
bun run beep quality package-verify @beep/repo-cli
bun run beep quality package-verify --quick @beep/repo-cli
bun run pkg:verify @beep/repo-cli
bun run pkg:verify:quick @beep/repo-cli
```

The root `pkg:verify` aliases point at this command; their implementation lives
inside `@beep/repo-cli`, not in repository-level scripts.

### Root Quality Aliases

Root quality scripts such as `lint`, `lint:fix`, `check`, `test`, `build`, and
`audit` are thin aliases into `beep-cli`. The `lint:fix` alias uses
`beep-cli lint --fix`; for an unscoped clean working tree it exits before the
full command tree loads, and for changed files it applies Biome only to the
changed file set. Use `bun run lint:fix --full` or `bun run lint:fix --repo`
when the aggregate Turbo `lint:fix` lane is required. Root lint Turbo lanes add
`--concurrency=3` by default to avoid saturating local machines with many
parallel package-level Biome workers; pass an explicit `--concurrency` value
when a different bound is needed.

Use `bun run beep lint policy` for the repo-wide policy gates without the
aggregate Turbo lint lane. It runs the law, allowlist, schema/reflection,
docgen, spelling, circularity, tagged-error, clone, and typos checks that must
stay advisory-free locally and in CI.

### `docgen quality`

Produce a report-only JSDoc quality review for exported symbols. The command
does not block on advisory findings; use `--score codex` when you want bounded
remediation packets for follow-up documentation work. Package-local runs write
`JSDOC_QUALITY.md` or `JSDOC_QUALITY.json` by default; use `--output` for a
scratch destination. Reports use schema v2 package status fields, so a
time-bounded package can appear as `partial` without discarding the rest of the
run. Codex packets are ranked and capped at 25 per run by default; use
`--packet-limit` to widen the work queue or `--packet-limit 0` to suppress it.

```bash
bun run beep docgen quality -p packages/shared/domain -o /tmp/jsdoc-quality.md
bun run beep docgen quality --changed-files --json
bun run beep docgen quality --all --score codex --packet-limit 25 -o /tmp/jsdoc-quality.json
```

### `docs`

Discover repository laws, skills, and policy gates through command-first output.

```bash
bunx @beep/repo-cli docs laws
bunx @beep/repo-cli docs skills
bunx @beep/repo-cli docs policies
bunx @beep/repo-cli docs find <topic>
```

### `quality`

Run repository operational quality lanes that are not package-local Turbo tasks.

```bash
bun run beep quality github-checks quality
bun run beep quality github-checks repo-sanity
bun run beep quality bun-audit
bun run beep quality test-tsgo
bun run beep quality tsgo-smoke
bun run beep quality tsgo-rules
bun run beep quality jsdoc-module-tags
bun run beep quality jsdoc-inventory
```

#### Admission transition journal

The scheduler writes `<admission-root>/journal.ndjson` under a fenced journal
lock. The event union accepts `yeet-admission-journal/v1`,
`yeet-admission-journal/v2`, and `yeet-admission-journal/v3` in the same file.
Each row has `_tag`, `schemaVersion`, `nonce`, `pid`, and an optional
`attemptId` (an `Option` after decoding).

| Event | Version | Other fields |
| --- | --- | --- |
| `admission-admitted` | v1 | `procStart`, `kind`, `weightTokens`, `priority`, `originKey`, `enqueuedAtMillis`, `admittedAtMillis` |
| `admission-released` | v1 | `releasedAtMillis`, optional `memoryPeakBytes` |
| `admission-lease-evicted` | v2 | `evictedAtMillis`, `reason: owner-dead-or-reused` |
| `admission-ticket-evicted` | v2 | `evictedAtMillis`, `reason: queued-submitter-death` |
| `admission-enqueued` | v3 | `procStart`, `kind`, `weightTokens`, `priority`, `originKey`, `checkoutRoot`, `branch`, `enqueuedAtMillis` |
| `admission-withdrawn` | v3 | `procStart`, `kind`, `priority`, `originKey`, `checkoutRoot`, `branch`, `enqueuedAtMillis`, `withdrawnAtMillis` |
| `admission-released` | v3 | All v1 release fields plus `checkoutRoot`, `branch` |
| `admission-lease-evicted` | v3 | All v2 lease eviction fields plus `checkoutRoot`, `branch`, `lastHeartbeatAtMillis` |
| `admission-ticket-evicted` | v3 | All v2 ticket eviction fields plus `checkoutRoot`, `branch` |

Current writers emit enqueue after ticket publication, admission during durable
promotion, and release during admitted-work cleanup. A ticket finalizer emits
withdrawal only when it removes a queued ticket without a published lease.
Withdrawal has no reason field: the finalizer does not classify why the wait
ended. A successful lifecycle joins enqueue, admission, and release by `nonce`;
an abandoned wait joins enqueue and withdrawal. Sub-envelope origin-gate-only
work creates no ticket or lease and emits no admission transitions.

V3 evictions require `protocol.json` with `schemaVersion:
"yeet-admission-protocol/v2"` and `eviction: "on"`. The scheduler protocol
command publishes this new marker under the same fenced journal lock. Missing,
unreadable, undecodable, and protocol-v1 markers disable v3 eviction emission.
Pre-v3 workers cannot decode protocol v2 and therefore leave a durable reap
claim pending, even if the v3 writer crashed after appending its receipt but
before acknowledging the claim. A v3-aware retry recognizes that receipt and
completes the claim without duplicating it. Rollout requires publishing the v2
marker before v3 evictions can begin; do not downgrade it while v3 claims remain
recoverable. Older ordinary appenders continue preserving opaque v3 rows.
The v3 lease eviction copies the last heartbeat from the lease saved in that
claim, so delayed recovery retains the original observation. `evictedAtMillis`
is the claim instant, not an asserted process death time.

Tickets, leases and the enqueue, admission, v3 release and withdrawal rows may
also carry three optional admission-unit keys (SCHE-08): `unit` (`tier`, a
`lane` gate family, or a `package` with its Turbo task), `weightSource`
(`static-seed`, `measured` with a sample count, or `conservative-fallback`) and
`owner` (the owning proof's nonce, process, attempt, checkout, branch, origin
and command). Writers add them only when `protocol.json` carries
`units: "on"` (`bun run beep quality scheduler protocol --units on`); the key
defaults to `off`, and with it off every record keeps its pre-unit bytes. Turn
it on only once every live checkout runs a revision that reads the keys. An
older checkout that rewrites the marker drops the key, which turns the fields
off again. Readers treat an absent key as a whole-tier unit with the static
seed, read a value they cannot decode as absent instead of failing the record,
and read a work kind from a newer writer as an unrecognized kind that stays
charged by its `weightTokens`.

The admission and v3 release rows may also carry one optional `pressure` key
(SCHE-09 slice 2), the scheduler's capacity and the host's pressure at that
transition: `capacityTokens`, `activeTokens` (every live lease, the row's own
included), `queuedTokens` and `queuedTickets` (the other tickets waiting),
`memAvailableGib`, the `some avg10` share of `/proc/pressure/{cpu,memory,io}`
(`psiCpuSome10`, `psiMemorySome10`, `psiIoSome10`) and `unadmittedSliceGib`
(`agent-runs.slice` `memory.current` minus the leases' cgroups in it). An
admission's stamp comes from the scan and capacity its admission was checked
against and rides the promotion transition, so recovery journals the same
values; a release's stamp is read just before the release row. A reading the
host cannot give (no pressure files, a writer outside the slice, a lease owner
whose cgroup membership cannot be read) is left out. Writers add the key only
when `protocol.json` carries `pressure: "on"`
(`bun run beep quality scheduler protocol --pressure on`) at the moment an
admission or release samples, so the switch applies to requests already
queued or running; recovery still journals a stamp an admission took. Every reader
revision ignores the key and every locked rewrite keeps each row's bytes, so
it can go on at any time; with it off every record keeps its earlier bytes.
`bun run beep quality scheduler history` counts the stamped rows and `--json`
lists them. No admission decision reads the stamp.

Preservation-era v1/v2 readers treat v3 rows as opaque: locked rewrites keep
their original bytes and relative source order, including across ring trimming.
The new reader decodes every supported version. Versioned releases and evictions
share `_tag` values, so the journal exposes schema-derived guards covering both
versions of each tag. Scheduler status and reap decisions use ticket, lease,
promotion, and claim files; journal decoding does not determine admission.

Journal writes remain best effort. The existing newest-200-admission boundary
still applies; a second cap retains at most 2,400 known rows (200 admissions ×
3 enqueue/admit/release rows × 4). The admitted ring has reserved slots; remaining
slots keep the newest other known rows inside that boundary. Thus queue-only
churn is bounded even without admissions, and it cannot displace the admitted
ring. Opaque rows are exempt from both limits and retain their bytes and source
order. Lock contention, write failures, retention, and mixed-version traffic can
leave incomplete observed chains. This is not a complete audit log or a bound
on bytes contributed by unknown rows or older writers.

### `yeet`

Run the canonical End-to-End Green operator path: deterministic repair, full
local proof, reviewed commit, push, hosted PR check monitoring, and merge
readiness.

```bash
bun run beep yeet repair
bun run beep yeet verify
bun run beep yeet publish --message "type(scope): summary"
bun run beep yeet monitor
```

`repair` runs deterministic write steps: changed-file lint fixes, local docgen,
and affected feedback. Affected test feedback is scoped to the unit lane;
integration stays in the full proof. `verify` runs the canonical full
local `quality github-checks pre-push` proof without
duplicate affected feedback first. `publish` requires reviewed staged changes,
commits them, runs the same `pre-push` proof against the new local commit, and
pushes only after that proof passes. `monitor` watches hosted PR checks for the
current branch. Bare `yeet --message ...` remains a publish alias.

Use `--plan --json` on any mode to inspect the planned steps without running
them. `publish --fast --monitor` is an explicit PR-branch-only exception for
cases where hosted PR checks replace the local full pre-push wait; the normal
`publish --message` path remains the default. `bun run audit:github pre-push`
remains the named full local fallback for secrets, security, SAST, and
manual proof outside Yeet. If Yeet passes locally but the PR fails in GitHub
Actions, treat that as a Yeet/quality parity bug or environment drift unless
the failure is clearly an external outage.

### `ci`

Render CI helper output from checked-in repo automation.

```bash
bun run beep ci append-turbo-summary
bun run beep ci append-turbo-summary .turbo/runs/latest.json
bun run beep ci append-gate-reports --artifact <task-outcome-artifact>
```

`append-gate-reports` prints the gate reports a job wrote as a grouped log with
annotations and appends their summary (the same lines `beep gate show` prints)
to the step summary.

### `codex`

Ingest Codex Cloud security findings and run the Codex security scan
(`docs/runbooks/codex-security.md`).

```bash
bun run beep codex findings ingest --from <export.csv>
bun run beep codex security preflight --output-dir <directory> --max-cost <usd>
```

## License

MIT
