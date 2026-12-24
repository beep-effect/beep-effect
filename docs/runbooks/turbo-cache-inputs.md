# Turbo cache input boundaries

## Choosing inputs

Turbo's default inputs honor Git ignores. Explicit positive globs can also
include ignored files, even when `$TURBO_DEFAULT$` appears in the same array.
For example, `**/package.json` can include installed dependency manifests and
Next build manifests. Adding `$TURBO_DEFAULT$` does not restrict that glob to
Git-visible files.

- Include files, environment variables and tool configuration the task reads.
- Exclude nested dependencies, build output, local worktrees and generated caches unless the task reads them.
- Declare outputs downstream tasks need restored on a hit.
- Leave tasks uncached when their result depends on state outside the hash, such as the Git index or live services.
- Check the root task and workspace overrides in a dry run.

## Verify a suspected miss

Run the same root command twice with `--summarize`, keeping the checkout and
environment stable. A root command may launch several Turbo invocations; inspect
every new summary and match the exact `taskId`.

```sh
bun run test -- --filter=@beep/text --summarize
bun run test -- --filter=@beep/text --summarize
```

Compare the task hash, input map, dependency hashes and cache status. A different
hash indicates changed computation identity. The same hash with a miss points
to cache availability, read/write policy, cleanup or verification failures.
Transit nodes without executable scripts do not prove an executable cache miss.

For a boundary change, test both directions: unrelated output writes must leave
the hash stable, and consumed source/configuration changes must invalidate it.
The CLI's native Turbo fixture tests cover every root task's declared direct
input, artifact stability for the corrected boundaries, package test aliases/dependency propagation,
and the docgen tool dependency graph. The fixtures initialize a committed Git
repository so they exercise normal Git-ignore semantics.

`REGEN_GOLDENS=1` requests mutation. The variable is hashed globally so a
regeneration result cannot seed the ordinary test cache: Turbo still writes
cache entries during forced execution. The CLI forces execution for this mode,
including repeated invocations, while retaining normal caching when it is unset
or disabled. Invoke raw Turbo with `--force` if regenerating outside the CLI
wrapper.

Some scanners consume generated-looking files. For example, package law checks
read TypeScript under `docs` and `.beep`; those files must invalidate that task.
Changing scanner scope is a separate behavior change. Cache exclusions must not
conceal files the scanner still checks.

## Remote cache access

A workstation or agent checkout reads the remote cache and never writes to it.
Remote reads need all four names in that checkout's `.env`:

```dotenv
TURBO_API=https://beep-turbo-cache.beep-effect.workers.dev
TURBO_TOKEN=op://<vault>/<item>/<field>
TURBO_TEAM=beep
TURBO_CACHE=local:rw,remote:r
```

`TURBO_TOKEN` is a 1Password reference to the checkout's read token, never the
token itself. If any of the four is missing or blank, or `TURBO_CACHE` holds
another value, the CLI runs Turbo with `--cache=local:rw`. A cache credential
that does not resolve has the same effect and never stops a check. Tokens are
issued and rotated in the [infra runbook](alchemy-infra.md#turbo-cache).

Enable a checkout from its root:

```sh
TURBO_API=<endpoint> TURBO_TEAM=<team-slug> TURBO_TOKEN_REF=op://<vault>/<item>/<field> \
  bun run beep cache remote-reads
```

`--checkout <path>` enables another checkout. The command accepts only an
`https` endpoint and an `op://` reference, so it cannot write a resolved secret
to disk. It leaves a name that already has a value unchanged, fills a blank
one, and refuses a `.env` that assigns one of the four names twice. When it
changes `.env`, it first saves a copy as `.env.backup-*` in the same directory.

Add `TURBO_TOKEN_REPLACE=1` to point `TURBO_TOKEN` at a different reference.
Only that name is rewritten.

Check the result without running a task:

```sh
bun run check --filter=@beep/types --dry=json
```

The CLI prints the Turbo command it runs. A working setup shows
`--cache=local:rw,remote:r`.
