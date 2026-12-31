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
app without a public `@beep/<app>` TypeScript package API: no `src/index.ts`
or package exports. Use app-local `@/*`
imports for tests and internal modules. `runtime-proof` is the explicit
exception for app workspaces that intentionally prove runtime package contracts;
it keeps the package-like scaffold.

### `codegen`

Generate barrel file exports for a package.

```bash
bunx @beep/repo-cli codegen [package-dir]
```

### `quality package-verify`

Verify one or more workspace packages in sequence. Omit the package name
when the Git working tree identifies exactly one changed package.

For packages with a `beep:lint` script, lint runs that script first and
then applies the repository's `lint:oxlint` to the package directory,
including tests. Without `beep:lint`, the lint step is skipped.

Full verification runs lint, the filtered repository audit and the type
check for documentation examples in order. A lint failure skips both
later steps. `--quick` runs lint and check concurrently. The check builds
upstream dependencies before running the package's `beep:check` script.

```bash
bun run beep quality package-verify @beep/repo-cli
bun run beep quality package-verify --quick @beep/repo-cli
bun run pkg:verify @beep/repo-cli
bun run pkg:verify:quick @beep/repo-cli
```

The root `pkg:verify` aliases invoke this command in `@beep/repo-cli`.

### Root Quality Aliases

Root quality scripts such as `lint`, `lint:fix`, `check`, `test`, `build`, and
`audit` are thin aliases into `beep-cli`. The `lint:fix` alias uses
`beep-cli lint --fix`; for an unscoped clean working tree it exits before the
full command tree loads, and for changed files it applies Oxfmt only to the
changed file set. Use `bun run lint:fix --full` or `bun run lint:fix --repo`
when the aggregate Turbo `lint:fix` lane is required. Root lint Turbo lanes add
`--concurrency=3` by default to avoid saturating local machines with many
parallel package-level Oxfmt workers; pass an explicit `--concurrency` value
when a different bound is needed.

Use `bun run beep lint policy` for the repo-wide policy gates without the
aggregate Turbo lint lane. It runs the law, allowlist, schema/reflection,
spelling, circularity, tagged-error, clone, and typos checks that must
stay advisory-free locally and in CI.

### `docgen doctest`

Check the TypeScript examples in JSDoc. `types` type-checks each one, `mark`
marks the ones that can run, and `verify` reports the ones that cannot.

```bash
bun run beep docgen doctest types --filter=@beep/schema
bun run beep docgen doctest mark --write
bun run beep docgen doctest verify
```

### `docs`

Refuse dead relative links and unknown `bun run beep` commands in the live documents.

```bash
bunx @beep/repo-cli docs links
```

### `quality`

Run repository operational quality lanes that are not package-local Turbo tasks.

```bash
bun run beep quality github-checks quality
bun run beep quality github-checks repo-sanity
bun run beep quality bun-audit
bun run beep quality test-tsgo
bun run beep quality tsgo-smoke
bun run beep quality jsdoc-module-tags
```

### `push` and `pr`

Push a branch, open its pull request, answer the review and merge it. CI checks
the pull request, so no local proof comes first.

```bash
bun run beep push
bun run beep pr open --title "type(scope): summary" --body-file <file>
bun run beep pr threads <n>
bun run beep pr reply --from <file>
bun run beep pr merge <n> --head <sha>
```

`pr merge` prints every reason that holds the merge and changes nothing while one
is left. The steps are in [the yeet skill](../../../../.claude/skills/yeet/SKILL.md).

### `yeet`

The older command for the same path. `merge-gate`, `merge`, `open`, `ready` and
`reply` run the `pr` commands; `publish` and `gh` have ended and name what to use.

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

## Maintenance safeguards

- Run `bun run beep laws discarded-nested-effect --check` to reproduce the Repo Sanity
  check for `Effect.sync` thunks that return an Effect immediately discarded by
  `Effect.asVoid` or `Effect.as`. Compose the inner Effect directly or defer it
  with `Effect.suspend`. Use `--json` for source ranges and scan counts.
- Run `bun run beep laws conflict-markers --check` to reproduce the Repo Sanity
  scan of tracked files. Omit `--check` to report locations without failing.
  The scan recognizes markers seven or more characters wide. A wider separator
  requires matching opening and closing widths. Markdown and MDX may quote
  markers inside code fences, including fences directly inside JSX. A seven-equals
  heading underline counts only inside an open conflict in those files.
- Worktree retirement renames the checkout before capture. Open descriptors
  still follow the renamed directory. Check for holders before and after
  capture, compare the fenced HEAD with the authorized commit, and preserve
  writes that recreate the original path if restoration is needed.
- The review window can carry over a base update only with proof that the
  PR patch stayed the same. Keep binary content in the comparison. A Git
  binary delta can copy bytes from its base without including them in the diff.
- For a runner image bake, verify the guest can fetch the revision from the
  canonical repository before launching an instance. A local branch or a
  fork alone cannot supply the guest checkout.
- Preserve the signed count for an implicit V8 else branch. The converter
  subtracts the consequent count from the parent count, and clamping the
  result changes the totals when coverage reports are combined.

## Running CLI regression tests

The default unit run excludes repository scans. Run the classifier against the
pinned path corpus with `vitest run --config vitest.repo-scans.config.ts test/ci-classifier-differential.test.ts`
from this package. Run `test/vitest-bun-serve-shim.test.ts` under Node to exercise
the shim's port reservations. Bun supplies its own server and skips those cases.

Keep shared fixtures read-only and give each cache-sensitive test its own Turbo
cache directory. For worktree removal tests, use a real child process with its
working directory inside the fixture. The archive fence reads the operating
system's process directory, so mocking `process.cwd()` alone misses live holders.

## License

MIT
