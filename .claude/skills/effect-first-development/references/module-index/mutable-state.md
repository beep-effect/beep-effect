# Effect module index: mutable state & transactions (Ref, Tx*)

Generated from effect 4.2.1 by `bun run beep effect-idioms index --write`. Do not edit by hand.

| Module | Summary | Repo home |
| --- | --- | --- |
| `@effect/atom-react` | React bindings for the Effect Atom modules |  |
| `effect/MutableHashMap` | Stores key/value entries in a mutable hash map. |  |
| `effect/MutableHashSet` | Stores unique values in a mutable hash set. |  |
| `effect/MutableList` | Mutable lists for collecting ordered values and draining them from the front. |  |
| `effect/MutableRef` | Stores synchronous mutable state in a small reference object. |  |
| `effect/Ref` | Stores fiber-safe mutable state inside Effect programs. |  |
| `effect/ScopedRef` | Stores a current value together with the scope that owns it. |  |
| `effect/SubscriptionRef` | Stores mutable state and publishes changes as a stream. |  |
| `effect/SynchronizedRef` | Stores mutable state whose updates run one at a time. |  |
| `effect/TxChunk` | Stores a `Chunk` inside transactional state. |  |
| `effect/TxDeferred` | Transactional deferred values for coordinating Effect transactions. |  |
| `effect/TxHashMap` | Transactional hash maps for storing and updating key-value pairs inside Effect transactions. |  |
| `effect/TxHashSet` | Transactional hash sets for storing unique values inside Effect transactions. |  |
| `effect/TxPriorityQueue` | Transactional priority queues whose state is stored in a `TxRef`. |  |
| `effect/TxPubSub` | Broadcasts values to subscribers inside Effect transactions. |  |
| `effect/TxQueue` | Transactional queues whose state changes participate in Effect transactions. |  |
| `effect/TxReentrantLock` | Coordinates shared access inside transactions with read and write locks. |  |
| `effect/TxRef` | Transactional references for coordinating mutable state with Effect transactions. |  |
| `effect/TxSemaphore` | Coordinates access to limited resources inside transactions. |  |
| `effect/TxSubscriptionRef` | Stores transactional state and publishes committed changes. |  |
| `effect/reactivity/AsyncResult` | Represents observable state for asynchronous values. |  |
| `effect/reactivity/Atom` | Reactive state primitives for values managed by an `AtomRegistry`. |  |
| `effect/reactivity/AtomHttpApi` | Connects typed `HttpApi` clients to atoms. |  |
| `effect/reactivity/AtomRef` | Mutable reactive references for local, in-memory state. |  |
| `effect/reactivity/AtomRegistry` | Stores and runs atoms for one reactive runtime. |  |
| `effect/reactivity/AtomRpc` | Connects typed RPC clients to atoms. |  |
| `effect/reactivity/Hydration` | Saves and restores serializable atom state. |  |
| `effect/reactivity/Reactivity` | Process-local invalidation for connecting writes to dependent reads. |  |
| `effect/ui/UiAtom` | Shares effect's Atoms with components, as providers of shared state. |  |
