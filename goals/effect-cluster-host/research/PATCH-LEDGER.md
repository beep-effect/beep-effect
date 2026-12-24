# Root patch ledger

| Package and root patch | Scope | Upstream thread | Removal condition | Reversal |
| --- | --- | --- | --- | --- |
| `@alchemy.run/effect-cluster@2.0.0-beta.88`, `patches/@alchemy.run%2Feffect-cluster@2.0.0-beta.88.patch` | Runner background namespace captures joined Sharding; TypeScript and compiled JavaScript | [#3423](https://github.com/alchemy-run/alchemy/issues/3423), historical [#3424](https://github.com/alchemy-run/alchemy/pull/3424); November record in [notes/upstream/SENT.md at 2c20080effa](https://github.com/beep-effect/beep-effect/blob/2c20080effa3243bd0f45871fa38336ad513f2d3/scratchpad/model-first-slices/notes/upstream/SENT.md) | A compatible published release routes all runner background calls without a calling-fiber Sharding service, preserves existing Sharding, waits for join and allows cancellation. Prove both entry formats with the canary and a real runner case before dropping the patch. | Remove the patchedDependencies entry and patch file, regenerate bun.lock and frozen-install. Keep host admission blocked until the release passes conformance. |

No domain patch is added: beta.88 already includes lease rescheduling, version
checks, held-instance refusal and shared RPC argument encoding. The older root
domain timer patch is absent on current main and is not restored speculatively.
The existing AWS root patch is unrelated and unchanged.

This routing patch does **not** supply the missing shard-ownership fence,
runner-pool identity or startup guard. Those must land as a coherent subsequent
slice with transaction, startup and bootstrap tests. Do not ship the prototype
startup guard without its ShardingConfig provision (prototype patch 11).

The `alchemy-cluster-background-sharding` hold tracks the published package.
Run `bun run beep holds probe alchemy-cluster-background-sharding --dry-run`
from the checkout. Each side installs into its own scratch directory and sets
`BEEP_CLUSTER_CANARY_ROOT` to that installation. The repository supplies
the test harness and Effect runtime. On 2026-12-21 both the pinned control
and npm latest resolved to unpatched beta.88 and reproduced the missing
service. An unrecognized entry layout or missing fixture needs investigation
before any removal decision.

Source comparison and unpublished-main distinctions:
[UPSTREAM-COMPARISON.md](./UPSTREAM-COMPARISON.md).
