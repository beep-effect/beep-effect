# Initial beta.88 slice verification

This checkpoint covers the first runner-routing patch. It does not complete P1
or admit the host. Every large command uses the shared bounded-check wrapper,
which serializes work and caps memory; tests run with one worker and no file
parallelism. No deployment, Docker/swarm operation or external post occurred.

| Check | Result |
| --- | --- |
| Published-package and immutable-main comparison | Complete; see UPSTREAM-COMPARISON.md |
| Install with updated manifest/patch | Passed; added only the beta.88 cluster package. Redundant semver lockfile deduplication churn was removed before the frozen proof. |
| Frozen install | Passed: `bun install --frozen-lockfile`, no lockfile changes |
| Routing canaries, source and compiled entries | Passed: 6 tests, 26 assertions; `bun test goals/effect-cluster-host/canaries/runner-background.test.ts` |
| Negative control on pristine published beta.88 | Confirmed: 4 expected failures (missing background Sharding and pre-join wait), 2 existing-service cases pass; exit 1. The six cases pass with the patch. |
| `@beep/alchemy-postgres` unit and PGlite conformance | Passed: 13 files, 119 tests; `bunx --bun --no-install vitest run --maxWorkers=1 --no-file-parallelism --exclude=test/integration/**` from its package |
| vault-sync in-memory, API and PGlite scenarios | Passed: 3 files, 51 tests; `bunx --bun --no-install vitest run test/vault-sync --maxWorkers=1 --no-file-parallelism` from documents/use-cases |
| Generated root projection | `bun run beep tsconfig-sync --check` reported no drift after regeneration |
| Dependency hold | `holds lint` covered every site. The scratch probe reproduced the failure on both beta.88 installs. A second CLI dry run returned `still-holds`. |
| Phase status and decisions | All 13 manifest capability tests passed. The six packet decisions had zero drift. The goal doctor reported no new blockers. |

No workspace package source or package manifest is edited in this slice, so
package-verify is not a touched-package handoff requirement. The two dependent
packages' behavior suites are run because the goal explicitly requires their
compatibility. External Postgres integration is not invoked. The canary's
namespace probe uses the real Effect runtime with a fixture service; it isolates
the exact installed routing closure and does not exercise the full cluster.

The strict shard-ownership fence, named runner pool, startup guard, effective
ShardingConfig propagation, complete conformance package, two-runner failure
cases, backup/restore and deployment generation remain required later work.
