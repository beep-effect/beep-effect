# Effect module index: concurrency & coordination

Generated from effect 4.2.1 by `bun run beep effect-idioms index --write`. Do not edit by hand.

| Module | Summary | Repo home |
| --- | --- | --- |
| `effect/Deferred` | One-time coordination cells for Effect programs. |  |
| `effect/Effect` | Describes workflows that run only when executed by the Effect runtime. |  |
| `effect/Fiber` | Operations for handles returned by forking effects. |  |
| `effect/FiberDiagnostics` | Tracks live fibers, their parents and waits, lifecycle events, and defects from fibers that ended without an observed waiter. |  |
| `effect/FiberHandle` | Manages at most one fiber inside a scope. |  |
| `effect/FiberMap` | Manages fibers by key inside a scope. |  |
| `effect/FiberSet` | Manages many fibers together inside one scope. |  |
| `effect/Latch` | Reusable synchronization primitives for coordinating fibers. |  |
| `effect/PartitionedSemaphore` | The `PartitionedSemaphore` module provides a semaphore for limiting concurrency across a shared permit pool while keeping waiters grouped by partition key. |  |
| `effect/Pool` | Shares scoped resources across fibers. |  |
| `effect/PubSub` | Broadcasts values from publishers to many subscribers. |  |
| `effect/Queue` | Passes values asynchronously between fibers. |  |
| `effect/Scheduler` | Controls how runnable Effect fiber tasks are dispatched. |  |
| `effect/Semaphore` | Limits how many effects can use a shared resource at the same time. |  |
| `effect/Supervisor` | Observes the lifecycles of fibers: when each one starts, blocks, unblocks and ends, and what a blocked fiber waits on. |  |
| `effect/SynchronizedRef` | Stores mutable state whose updates run one at a time. |  |
| `effect/TxDeferred` | Transactional deferred values for coordinating Effect transactions. |  |
| `effect/TxPubSub` | Broadcasts values to subscribers inside Effect transactions. |  |
| `effect/TxQueue` | Transactional queues whose state changes participate in Effect transactions. |  |
| `effect/TxReentrantLock` | Coordinates shared access inside transactions with read and write locks. |  |
| `effect/TxSemaphore` | Coordinates access to limited resources inside transactions. |  |
| `effect/persistence/PersistedQueue` | Stores schema-encoded queue work in persistent storage. |  |
| `effect/ui/html/HtmlScheduler` | A Scheduler for the browser, which keeps fiber work from holding up the page's rendering and input. |  |
