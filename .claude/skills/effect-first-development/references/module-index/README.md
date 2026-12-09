# Effect module index

Generated from effect 4.2.1 by `bun run beep effect-idioms index --write`. Do not edit by hand.

Every public module of the installed `effect` package and every installed `@effect/*` catalog package, grouped by the need it answers, so finding the module for a need is one lookup: `bun run beep effect-idioms lookup resilience`. A module that answers several needs is listed in each of their slices.

To regenerate after an Effect bump, run `bun run beep effect-idioms index --write` and commit the result. The needs of each module, the excluded modules and the repo homes come from the curated tables in `packages/tooling/tool/cli/src/commands/EffectIdioms/EffectModuleNeeds.model.ts`; the generator fails while an installed module is in neither the needs nor the exclusion table, or a table names a module that is not installed. `bun run beep effect-idioms index --check` fails when these files differ from what the installed packages would generate, and the repo-cli test `effect-idioms-index.test.ts` makes the same comparison.

A summary is the first sentence of the module's leading documentation comment in its installed `src` file. An `@effect/*` package whose `src/index.ts` has no prose falls back to its `package.json` description; a module with neither shows (no summary shipped). The Repo home column names the `@beep/*` workspace package the repo uses for that need instead of, or on top of, the Effect module.

| Need | Slice | Modules |
| --- | --- | --- |
| time & scheduling | [time.md](time.md) | 9 |
| resilience (retry, timeout, rate limit, circuit breaker) | [resilience.md](resilience.md) | 5 |
| concurrency & coordination | [concurrency.md](concurrency.md) | 23 |
| caching & request batching | [caching.md](caching.md) | 15 |
| collections & graphs | [collections.md](collections.md) | 18 |
| mutable state & transactions (Ref, Tx*) | [mutable-state.md](mutable-state.md) | 29 |
| numbers, money & sizes | [numbers.md](numbers.md) | 6 |
| text, formats & encoding | [text.md](text.md) | 42 |
| comparison, hashing & identity | [comparison.md](comparison.md) | 16 |
| streaming | [streaming.md](streaming.md) | 17 |
| files, processes & terminal | [files-processes.md](files-processes.md) | 23 |
| network, HTTP & RPC | [network.md](network.md) | 115 |
| storage (sql, persistence, eventlog) | [storage.md](storage.md) | 46 |
| config & secrets | [config.md](config.md) | 10 |
| crypto | [crypto.md](crypto.md) | 26 |
| observability | [observability.md](observability.md) | 28 |
| CLI | [cli.md](cli.md) | 16 |
| UI (components, views, routing, kit) | [ui.md](ui.md) | 116 |
| AI | [ai.md](ai.md) | 31 |
| distributed (cluster, workflow, workers) | [distributed.md](distributed.md) | 59 |
| modeling (Schema, Brand, Match, Option, Result) | [modeling.md](modeling.md) | 41 |
| wiring & runtime (Layer, Context, Scope) | [wiring.md](wiring.md) | 18 |
| testing | [testing.md](testing.md) | 31 |

## Excluded modules

| Module | Reason |
| --- | --- |
| `@effect/tsgo` | The Effect language service binary and its lint presets: editor and CI tooling, no runtime module. |
| `effect/HKT` | Type-level plumbing for higher-kinded generic code; no program need imports it directly. |
| `effect/NonEmptyIterable` | Type-level marker for non-empty iterables; it ships no runtime operations to look up. |
| `effect/Pipeable` | The shared `pipe` method protocol every Effect data type already implements. |
| `effect/Types` | Compile-time utility types; no runtime need. |
| `effect/Unify` | Type-level unification protocol for Effect's own data types. |
| `effect/Utils` | Generator and variance internals behind `gen` APIs; documented as not for application code. |
| `effect/schema/SchemaCompiler/runtime` | Runtime support imported only by modules the schema AOT compiler generates. |
