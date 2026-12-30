# Repo Utils and Repo Gate Run declarations

At `3e32bb0be9e`, applying the declaration rule to these two source
directories found 535 tags outside the four allowed on declarations.
Two internal exports in the memory history backend also lacked categories.

| Package | Files checked | Tag errors before | Unit tests passed |
| --- | ---: | ---: | ---: |
| @beep/repo-utils | 27 | 339 | 197 |
| @beep/repo-gate-run | 18 | 196 | 136 |

The migration removed placeholder versions and kept argument descriptions,
results and effects in prose. The private graph helpers and symbol identity
remain local. Run Oxlint with `.oxlintrc.docs.json` on both source trees.
It reported zero diagnostics. Both packages passed type checks and package
verification including lint, audit and examples.

## Declaration comparison

For each revision and package, run `tsrs -p tsconfig.json` with
`--emitDeclarationOnly --removeComments --declarationMap false`.
Use distinct output and build info paths for each run. Compare relative
paths and bytes with `--stripInternal true`, then with `--stripInternal false`.
All 45 files matched in each mode.

For each revision and mode, stage both declaration directories as
`dist` in an empty consumer project with the packages' publish export maps.
Compile a strict NodeNext consumer with library checking skipped. Assign
the root `shellQuote` to its `Shell` leaf type and use the result as a
string. Assign the root `REPO_CLI_PREFIX` to the intersection of its
`RepoPointers` leaf type and the literal `"bun run beep "`.
All four consumers passed.

Adding an import of the internal Gate Run memory backend produced TS2307.
Importing `makeMemoryBackend` from the root and `fromAdjacencyList` from the
Repo Utils Graph leaf each produced TS2305. These were the only three errors
in each negative run. This checks type resolution independently of the
workspace's source aliases.

## Workspace discovery boundary

Repo Workspaces still exposes `./internal/*` in its source and publish maps.
Its stripped `internal/limits.d.ts` exports nothing, while ordinary output
exports `MAX_ENUMERATION_DEPTH`, `MAX_ENUMERATION_ENTRIES` and
`PRUNED_DIRECTORIES`. Account for those consumers before retiring the three
visibility tags. The two packages above do not change that boundary.
