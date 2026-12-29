# Dependency holds

A **hold** keeps a package away from the version it would otherwise get. There
are four kinds, each in the file that enforces it:

- a name in `heldDependencies` of `syncpack.config.ts`, which `bun run deps:update` skips
- a root `overrides` entry in `package.json`
- a `patchedDependencies` entry in `package.json`
- a package or advisory that `osv-scanner.toml` accepts

Every hold has a file under [`decisions/`](../../decisions/) that says why it
exists and, after "Ends when:", what must happen before the version moves.

```sh
bun run beep decisions for syncpack.config.ts                        # all held names
bun run beep decisions for package.json#overrides.zod                # one hold
bun run beep holds lint                                              # every hold has its file
bun run beep decisions check                                         # every file still has its hold
```

To add a hold, make the config entry and write
`decisions/<YYYY-MM-DD>-<slug>.md` in the same pull request. Name the slug after
the reason, and list each entry under `governs`, for example
`syncpack.config.ts#heldDependencies.vitest`. To end one, show that its exit
condition is met, then remove the entry and the file together. The key of a
patch carries its version, so `governs` changes with each bump of a patched
package.

Nothing probes a hold on a timer. Read the files at each `deps:update`.

The Alchemy names are held from syncpack only. Every `/deps-update` run moves
them with `bun run beep vendor alchemy repin main`
([runbook](alchemy-infra.md#vendored-builds-of-one-upstream-commit)).
