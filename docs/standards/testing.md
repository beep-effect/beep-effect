# Testing by boundary

Start with the smallest test that can distinguish the change. Name the
observable result, including what cannot happen on failure.

| Subject | Evidence |
| --- | --- |
| Domain rule | Valid, invalid and boundary values with no runtime dependencies |
| Schema or codec | Unknown input, precise rejection, encode/decode round trip and stored examples |
| Use case | Run against in-memory ports. Assert outputs and interactions, including calls that must never happen |
| Port | Run the same behavioral contract against a fake and the real adapter on synthetic data |
| Driver | Verify request shape, response decoding, failure translation and cleanup |
| Host | Check access, Layer composition, persistence, restart and shutdown |
| App | Test command parsing, wiring, exit status and isolation between loops |

## Effect tests

Use the repository test runner's Effect tests and provide dependencies with
Layers. Use a scoped fixture for temporary resources. Advance the test clock
for polling, backoff and expiration. Synchronize concurrent tests on an
observable event. A delay alone cannot prove a fiber has started.

Use `Effect.flip` for an expected rejection. Inspect the exit when the
distinction between a failure, a defect and interruption matters. Verify
that a resource is released when the consumer fails or is interrupted.
`beep/no-manual-effect-runtime-in-tests` keeps runtime ownership with the runner.

In package tests import source through `@beep/*` public exports. Use relative
paths for test helpers, fixtures and snapshots only. Keep integration tests
under `test/integration`. Use synthetic identifiers and reserved invalid
domains. Never exercise recovery launches, live mail or a production service
to see whether a code edit works.

## Compatibility

For a protocol change, add an unhandled variant as a negative control and
check that the closed handler refuses it. For a persistence change, read an
old fixture, write the new result and check the rollback reader. For a
permission change test denial as well as success.

Keep properties reproducible and retain the smallest counterexample. Pin
canonical values independently of the implementation. Do not compute an
expected digest by calling the code under test.

## Shared Vitest workers

Vitest passes an explicit argument list to forked workers. On Node versions
below 24 the shared config passes the Float16Array flag even if the parent
already has it. The setup reads the property seed with its own configuration
provider so tests can still stub the environment before the default provider
takes its first snapshot.

In a browser worker, Node 26 can expose a non-enumerable local storage getter
without backing storage. The setup checks the descriptor without invoking the
getter and supplies isolated in-memory storage before app modules load.

The Node adapter for Bun servers reserves ports 20000 through 31999 across
workers because callers read the port before the asynchronous bind completes.
A reservation lasts until shutdown or process exit. A reclaimer keeps a hard
link to the inspected lock until it publishes the replacement. On readers
without Bun's batched read method, the adapter returns a single chunk per
batch and leaves locking and cancellation on the original reader.

## Verification

Run focused tests from the package, then
`bun run beep quality package-verify <@beep/package>` at the root.
Use `--quick` only when lint and type checking cover the changed surface.

If removing a test file, identify every surviving behavior it covered and
where it is tested now. Compare focused coverage with the
[coverage baseline](../../ledgers/coverage.regression-baseline.jsonc).
Never lower a threshold to hide a lost assertion.
