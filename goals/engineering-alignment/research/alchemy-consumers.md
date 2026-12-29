# Alchemy infrastructure compatibility

At `89eb7c5f487`, `bun run beep vendor alchemy check` verified all 22
[kept archives](../../../vendor/alchemy/README.md), the manifests, catalog,
overrides and lockfile. The Alchemy commit is
`a9196b9c6ea72b79412fd862af731549dbb72664`. The Distilled packages use
the submodule commit `7007a75da8f54f7390dfbf7926c670c3b56721c6`.

## Frozen installation

Export the tracked package manifests, Bun configuration, lockfile, patches
and vendor directory into an empty directory outside the workspace. Use
a populated Bun cache for ordinary registry dependencies. On Linux, run
these commands from that directory with Bun 1.5.0 and user namespaces enabled.

```sh
before=$(sha256sum bun.lock)
unshare --user --map-root-user --net bun install --frozen-lockfile --ignore-scripts
test "$before" = "$(sha256sum bun.lock)"
```

The isolated namespace had only loopback. Bun installed 746 packages and
left the lockfile unchanged. This checked dependency resolution without
the build registry. It did not exercise lifecycle scripts or a cold cache.

For each entry in [sources.json](../../../vendor/alchemy/sources.json),
verify the stored SHA-256 and installed name and version. Compare each
regular tar member after removing the leading `package/` with the same
path in the installed package. Of 50,263 files, 50,261 matched directly.
The remaining two were `@alchemy.run/aws` files `src/IAM/Role.ts` and
`lib/IAM/Role.js`. Copy those two into scratch space with paths intact,
reverse the [role patch](../../../patches/alchemy-aws-role-delete-keeps-boundary.patch)
there with `git apply --reverse`, and compare again. Both matched.

## Consumer tests

The following package suites ran on `b28611c0ed1`. Their sources and
vendored archives match `89eb7c5f487`. The installed vendored files used
by the tests matched the isolated install at `a9ffc249197`. The second
install at `89eb7c5f487` reproduced the archive comparison above, including
identical patched files.

Run `bun run beep:test` in each indicated workspace. For Repo CLI use
`bun run beep:test test/vendor-alchemy*.test.ts` to select the vendor tests.

| Workspace under packages/tooling | Files | Passed |
| --- | ---: | ---: |
| infra/ci-runners | 14 | 141 |
| infra/cost-controls | 4 | 59 |
| infra/github | 9 | 71 |
| infra/turbo-cache | 3 | 19 |
| library/alchemy-aws-extras | 6 | 21 |
| library/alchemy-github-runners | 14 | 135 |
| library/alchemy-vercel | 4 | 40 |
| tool/cli | 6 | 129 |

The [role deletion test](../../../packages/tooling/infra/ci-runners/test/RoleDeleteKeepsBoundary.test.ts)
uses fake IAM calls to verify that both copies leave the permissions
boundary in place until role deletion. These tests exercised local
consumers without deploying infrastructure.

## Domain qualification at the same commit

Adding Review brought the archive count to 29. The seven additions are
Domain, Symbolic and five platform packages. The existing pins did not move.
`bun run beep vendor alchemy check --install` installed 760 packages from an
empty cache with the build registry blocked. The ordinary npm registry was
available. The frozen lockfile stayed unchanged.

Repeating the network-isolated procedure above with the expanded pin also
installed 760 packages. Of 51,020 files compared, only the same two patched
AWS files differed. All 486 infrastructure and adapter tests and 129 vendor
CLI tests in the table passed again.

Include `packages/review/domain` and `tsconfig.base.json` in the isolated
export. Run the following from its root.

```sh
unshare --user --map-root-user --net bunx --bun vitest run packages/review/domain/test/Batch.prove.test.ts
```

All three [qualification tests](../../../packages/review/domain/test/Batch.prove.test.ts)
passed on Linux x64. The prover checked that a locked batch has a verdict and
no command emits an event after locking. Exploration completed through three
commands. The native engine resolved to the installed Linux x64 package and
visited 16 states and 32 transitions for the guarded model. Removing the
verdict guard produced a confirmed violation. Both searches found the same
three commands in order, RecordVerdict, LockBatch, RecordVerdict.

These [synthetic fixtures](../../../packages/review/domain/test/fixtures/Batch.aggregate.ts)
qualify the tools only. Verification of the actual Review model, concurrent
writes, history recovery and other platforms remains open. Follow the
[pin reversal constraints](../../../decisions/2026-12-29-alchemy-vendored-from-one-commit.md)
for state store format 2.
