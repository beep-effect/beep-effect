# Effect module index: caching & request batching

Generated from effect 4.2.0 by `bun run beep effect-idioms index --write`. Do not edit by hand.

| Module | Summary | Repo home |
| --- | --- | --- |
| `effect/Cache` | Caches values loaded by an Effect lookup function. |  |
| `effect/LayerMap` | Caches scoped services selected by key and built from layers. |  |
| `effect/RcMap` | Shares scoped resources by key and releases them when no one is using them. |  |
| `effect/RcRef` | Reference-counted handles for sharing one scoped resource across many scoped users. |  |
| `effect/Request` | Typed request values for data loading with `Effect.request`. |  |
| `effect/RequestResolver` | Resolves data requests made with `Effect.request`. |  |
| `effect/Resource` | Stores refreshable scoped values. |  |
| `effect/ScopedCache` | Caches values that need scoped resource management. |  |
| `effect/graphql/GraphQLResolver` | Batch lookups through a GraphQL client method with `RequestResolver`. |  |
| `effect/http/Etag` | HTTP entity tag values and metadata-based generator layers. |  |
| `effect/persistence/PersistedCache` | Combines in-memory caching with durable storage for `Persistable` requests. |  |
| `effect/reactivity/Reactivity` | Process-local invalidation for connecting writes to dependent reads. |  |
| `effect/sql/SqlResolver` | Schema-aware `RequestResolver` helpers for SQL-backed data loading. |  |
| `effect/ui/Query` | A keyed data cache. |  |
| `effect/ui/QueryPersistence` | Persists `persist: true` query Successes to a `KeyValueStore` and restores them into the next cache so reloads show the last data while refetching, including offline. |  |
