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

## Verification

Run focused tests from the package, then
`bun run beep quality package-verify <@beep/package>` at the root.
Use `--quick` only when lint and type checking cover the changed surface.

If removing a test file, identify every surviving behavior it covered and
where it is tested now. Compare focused coverage with the
[coverage baseline](../../ledgers/coverage.regression-baseline.jsonc).
Never lower a threshold to hide a lost assertion.
