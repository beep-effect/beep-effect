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

## Recheck after the pin changed

The [tracked export at 0a0907c738f](packaged-practice-access.md#repeat-from-tracked-inputs)
used Alchemy `d9b514bbb9ab855dd50f9bb2e0d8725e37f15667` and the same
Distilled commit as above. With external networking disabled,
`bun run beep vendor alchemy check` verified 29 archives and lockfile
resolutions. The older counts above apply only to the earlier pin.

Repeat the regular-file comparison above with both patches from the root
manifest. Check each installed name and version. For each tar member,
compare the installed bytes and the bytes from a scratch copy with its
patch reversed. Only five installed files differed.

- The AWS role patch changed the same two files as before.
- The [domain patch](../../../patches/alchemy-domain-rpc-declarations.patch)
  changed `lib/Query.d.ts`, `lib/ReadRpcs.d.ts` and `lib/View.d.ts`.

After reversal all 51,020 regular members matched. Extra installed files
were confined to nested dependencies and Bun tag files. This verifies
the retained archives and installation. Upstream builds were not rerun.

In `packages/tooling/tool/cli` run the following on Linux.

```sh
unshare -Urn sh -ec 'ip link set lo up; bun run beep:test test/vendor-alchemy*.test.ts'
```

All 129 tests in six files passed. With loopback down, nine proxy tests
failed opening local sockets. Enabling only loopback fixed those failures.
The consumer suite counts below remain historical.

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
qualify the tools only. The next rehearsal covers the actual Review model
on Linux x64. Other platforms remain unverified. Concurrent writes and
history recovery have separate [storage tests](practice-storage.md). Follow the
[pin reversal constraints](../../../decisions/2026-12-29-alchemy-vendored-from-one-commit.md)
for state store format 2.

## Three domain suites at fc597d13fc0

A fresh Git archive of this revision started without node_modules. A Linux
x64 network namespace had only loopback. Bun 1.5.0 used its populated cache
and installed 768 packages offline. The frozen lockfile stayed byte-identical.
Node 22.23.4 ran Vitest 5.1.2. Run these commands inside the namespace,
starting at the archive root.

```sh
set -eu
bun install --frozen-lockfile --offline --ignore-scripts
bun run prepare
bun run beep vendor alchemy check
bun run tsrs -p vendor/alchemy/tsconfig.consumer.json
export SYMBOLIC_BINARY="$PWD/node_modules/@alchemy.run/symbolic-linux-x64/bin/symbolic"
reports="$PWD/.beep/model-nightly"
mkdir -p "$reports"
for mode in false true; do
  export BEEP_MODEL_NIGHTLY="$mode" SYMBOLIC_CACHE="$PWD/.beep/solver-$mode"
  for slice in intake matters review; do
    (cd "packages/$slice/domain" &&
      node ../../../node_modules/vitest/vitest.mjs run --sequence.concurrent=false \
        --hookTimeout=120000 --reporter=json --outputFile="$reports/$slice.json")
  done
  cp -r "$reports" "$PWD/.beep/results-$mode"
done
bun run beep quality nightly-models
```

The vendor check matched all 29 archives at d9b514b. The consumer type
check passed. Each profile passed 12 Intake, 26 Matters and 40 Review
tests across 20 files. Vitest reported 2.34, 1.08 and 5.42 seconds
respectively for the PR profile and 1.46, 1.25 and 14.94 seconds nightly.

| Search | PR | Nightly |
| --- | ---: | ---: |
| Docket sequences / states | 28 / 12 | 48 / 20 |
| Authorize staffing pairs / reads | 16 / 576 | 64 / 4096 |
| Qualification Batch sequences / states | 5 / 5 | 9 / 9 |
| ReviewBatch sequences / states | 125 / 94 | 8590 / 7114 |
| RevisionStep histories | 512 | 4096 |
| Question histories | 20672 | 368928 |

The nightly command accepted 15 checks. Substituting each slice's PR
report separately caused rejection at the first missing deeper check.
Restoring all three nightly reports reproduced the same verified JSON.

For the PR profile a disposable copy of CoverageArtifacts.ts exposed
UnitResults and verifyModelResults. The probe decoded each successful
report and passed its relative file names as both expected and actual
files. It accepted 15 checks. Deleting each required assertion's metadata
in turn produced 15 evidence errors. This isolates evidence validation.
The probe does not exercise CI file selection, sharding or artifact sealing.

Changing the Domain archive integrity string in a disposable bun.lock
made the vendor check identify the mismatched Domain hash. Changing the
archive path also prevented frozen installation, but Bun reported a glob
resolution error, so only the vendor check localized the fault. Restoring
the original lock restored offline installation and all 29 pin checks.

## Reversing the dependency pin at 0430d555e8c

Two clean Linux x64 exports of the same Beep revision exercised the previous
Alchemy build and the restored current build. Neither used a deployed state store.
The [state format constraint](../../../decisions/2026-12-29-alchemy-vendored-from-one-commit.md)
still applies to deployed infrastructure.

To reproduce the previous build, start with a source archive of `0430d555e8c`.
Replace the 29 tarballs, sources.json and vendor README with the copies from
`081df38a5f62`, the parent of the dependency update. Keep the current consumer
type check and both patches. In package.json and bun.lock change the pin suffix
from `d9b514b` to `a9196b9`, including patch keys. For each archive replace its
lockfile integrity value with the SHA-512 value from the matching archive row
in the older lockfile. This keeps unrelated dependency updates in place.

Run the frozen install and both domain profiles above in a fresh network namespace.
Run the eight consumer suites listed above with only loopback enabled. Restore
the current build from a fresh archive of `0430d555e8c` and repeat with separate
installation directories and solver caches. Both installs used Bun 1.5.0 with
a populated registry cache. Both retained their lockfile bytes and passed
the vendor check for 29 archives and the consumer type check.

| Check | Previous a9196b9 | Restored d9b514b |
| --- | ---: | ---: |
| Consumer tests including the AWS deletion patch | 616 | 616 |
| Intake, Matters and Review tests, PR profile | 214 | 214 |
| Intake, Matters and Review tests, nightly profile | 214 | 214 |
| Nightly model assertions accepted | 15 | 15 |

The installed Linux Symbolic binaries differed (SHA-256 prefixes `febdb0543ad2`
and `4a43540c2d24`). For each profile, sorting the Vitest assertions by
`[fullName, status, meta]` gave byte-identical results across pins, including
the proof and bounded search metadata. Consumer names and statuses matched.
No test failed or was pending. This exercise covers dependency reversal using
retained archives. It did not contact the upstream build service or deploy.

## Repin from upstream and restore the original tree

On 2026-12-31, an isolated export of Beep `0430d555e8c` reproduced all 29
archives from the retained Alchemy commit without changing a tracked file.
The rehearsal then advanced to `693ec4bca5b4b038e70d35611fddb3d74d60316d`.
The Vercel package came from its pinned Distilled submodule `f6d56fe6befb54507945bc454b39594a65ea67ee`.
The exercise changed no deployed resources.

Use a disposable repository initialized from that export with no remotes.
Commit the clean export and save its tree and archive hashes. Use Bun 1.5.0.

```sh
original=$(git rev-parse HEAD)
sha256sum vendor/alchemy/*.tgz > ../original-archives.sha256
bun run beep vendor alchemy repin d9b514bbb9ab855dd50f9bb2e0d8725e37f15667
git diff --exit-code
bun run beep vendor alchemy repin 693ec4bca5b4b038e70d35611fddb3d74d60316d
bun run beep vendor alchemy check --install
```

The cold install resolved 765 packages with the build registry blocked. It used
the public npm registry for ordinary dependencies. In a separate
fresh export of the candidate, removing the Domain patch from both the
manifest and lockfile failed the standalone consumer check in Query, ReadRpcs
and the view without a state schema. Keeping both patches passed that check.
Run the consumer and model suites as above. All 616 consumer tests and
214 assertions in each domain profile matched the retained results, including
model metadata. The nightly verifier accepted 15 assertions across six files. Seven carried
proof results, six carried bounded searches, one exercised native execution and
one replayed a lock. One of the proofs also checked a counterexample. These
counts describe this revision and the declared search bounds only.

Commit the candidate in that disposable repository before reversing the pin.
The repin command requires a clean input. Keep the original commit available
even if the build registry still serves the old packages.

```sh
bun run beep vendor alchemy repin d9b514bbb9ab855dd50f9bb2e0d8725e37f15667
sha256sum -c ../original-archives.sha256
git add -A -- vendor/alchemy package.json bun.lock
git diff --cached --stat "$original"
```

All archive hashes matched. The two pin dates changed and Bun resolved
`@effect/sql-d1` to 4.2.3 instead of 4.2.0, among other lockfile changes.
To reproduce the exact original tree, restore those three files in the
disposable repository and verify the entire index and working tree.

```sh
git restore --source="$original" --staged --worktree -- \
  bun.lock vendor/alchemy/README.md vendor/alchemy/sources.json
test "$(git write-tree)" = "$(git rev-parse "$original^{tree}")"
git diff --exit-code "$original"
unshare --user --map-root-user --net bun install --offline --frozen-lockfile --ignore-scripts
bun run beep vendor alchemy check
git diff --exit-code "$original"
```

The tree matched `f75768382ff1305e3edc8e7e24897c1781683d86` and the frozen
offline install and archive check passed. For an actual rollback, restore
the saved complete pin and lockfile together. Regenerating the same archives
alone does not reproduce the dependency graph.

## Core domain evidence at 0713810b8b9

The 33 concepts below have different scopes. A model declaration shows
ownership. A test shows the behavior it exercises. Neither establishes
that every application entry point runs the same policy.

| Concepts | Evidence and remaining checks |
| --- | --- |
| Model, Aggregate, Key | [ReviewBatch](../../../packages/review/domain/src/ReviewBatch/ReviewBatch.aggregate.ts) keys both commands by batch. [Review](../../../packages/review/domain/src/Review.model.ts) also owns Question. [Intake](../../../packages/intake/domain/src/Intake.model.ts) owns Docket. [Matters](../../../packages/matters/domain/src/Access/Matters.model.ts) exposes only the Authorize query. |
| Command, Event, Rejection, CommandIdReused | [Docket](../../../packages/intake/domain/test/Docket.test.ts), [Question](../../../packages/review/domain/test/Question.test.ts) and [ReviewBatch](../../../packages/review/domain/test/ReviewBatch.test.ts) exercise retries with matching and changed payloads. Check refusal tags again at each host boundary. |
| ImportOutOfOrder, UnexpectedVersion | [Batch import](../../../packages/review/domain/test/Batch.import.test.ts) asserts the offending index and the expected and observed versions on a fixture. Check real import content against the frozen source independently of the returned version. |
| Api, InMemory, protocolInProcess | [Open items](../../../packages/review/domain/test/OpenItems.test.ts) uses an in-process client. ReviewMemory supplies the in-memory platform. Durability requires the separate [storage tests](practice-storage.md). |
| Projection, Query, Read | The open-items tests check timestamp ties and redelivery. [Question tests](../../../packages/review/domain/test/Question.test.ts) check return-day ordering. [Authorize](../../../packages/matters/domain/test/Authorize.search.test.ts) covers access decisions over bounded staffing inputs. |
| Prove, Explore | ReviewBatch and Docket run symbolic proofs and bounded exploration. Check the bounds and opaque helpers in the [profile results](#three-domain-suites-at-fc597d13fc0) before interpreting a pass. |
| Native, Verify, DefinitionError | [Native qualification](../../../packages/review/domain/test/Batch.prove.test.ts) checks valid and broken fixtures. Still require evidence for missing handlers and every real model obligation before claiming model-wide verification. |
| Story | Compare allowed, rejected and no-op paths against each command and event. The retry tests alone cannot establish complete coverage. |
| Annotations | [Stored identity tests](../../../packages/matters/domain/test/StoredIdentity.test.ts) cover Matters names. Check each migrated schema against its persisted identifier. |
| CatchUp, DefaultConsistency, ConsistencyTimeout, WaitTimeout | [OpenItems](../../../packages/review/domain/test/OpenItems.test.ts) observes a stale read, a catch-up timeout and a receipt-bound read that completes after delivery. The test-only BatchActivity view exercises a predicate timeout and a strong command. [Journal replay](../../../packages/review/host/test/VerdictJournal.test.ts) separately checks recovery after a stalled drain. |
| Middleware, RequestContext, setExpiry, Telemetry | Verify access before disclosure, expiry during a live read and redaction of diagnostics for each served operation. A standalone access query covers only the decision. |
| ReceiptKey, SecretReceiptKey, ReceiptKeyError | [Signed writes across processes](practice-storage.md#signed-writes-across-processes) checks the original key, changed key, stream, version and malformed signature. [OpenItems](../../../packages/review/domain/test/OpenItems.test.ts) also checks that signing failure leaves the committed verdict readable. |
