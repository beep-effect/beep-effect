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

## Remaining qualification

The pin does not include `@alchemy.run/domain`. Derive its dependencies
from the same upstream build when adding the Review consumer. Repeat
the installation and consumer checks on the candidate, prove a valid model,
detect a deliberately broken invariant and run the required bounded searches
before adoption. Follow the [pin reversal constraints](../../../decisions/2026-12-29-alchemy-vendored-from-one-commit.md)
for state store format 2.
