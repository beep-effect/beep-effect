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
