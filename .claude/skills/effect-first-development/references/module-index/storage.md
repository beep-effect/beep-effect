# Effect module index: storage (sql, persistence, eventlog)

Generated from effect 4.2.2 by `bun run beep effect-idioms index --write`. Do not edit by hand.

| Module | Summary | Repo home |
| --- | --- | --- |
| `@effect/platform-browser` | Platform specific implementations for the browser |  |
| `@effect/platform-bun` | Platform specific implementations for the Bun runtime |  |
| `@effect/platform-node` | Platform specific implementations for the Node.js runtime |  |
| `@effect/sql-pg` | A PostgreSQL toolkit for Effect | `@beep/postgres` |
| `@effect/sql-pglite` | A PGlite toolkit for Effect | `@beep/pglite` |
| `@effect/sql-sqlite-bun` | A SQLite toolkit for Effect | `@beep/sqlite` |
| `@effect/sql-sqlite-node` | A SQLite toolkit for Effect |  |
| `effect/cluster/MessageRetention` | Deletes a persisted cluster entity's completed requests from message storage once they are older than a retention. |  |
| `effect/cluster/MessageStorage` | Stores Effect Cluster messages and replies behind a pluggable backend. |  |
| `effect/cluster/RunnerStorage` | Stores runner registration and shard-lock state for cluster sharding. |  |
| `effect/cluster/SqlMessageStorage` | Persists cluster mailbox messages and replies in SQL. |  |
| `effect/cluster/SqlRunnerStorage` | Stores cluster runner registration and shard ownership in SQL. |  |
| `effect/eventlog/Event` | Typed event definitions for the unstable event-log system. |  |
| `effect/eventlog/EventGroup` | Defines groups of typed events for the unstable event-log system. |  |
| `effect/eventlog/EventJournal` | Stores event-log entries and replication state. |  |
| `effect/eventlog/EventLog` | Runtime for writing typed events to an event journal. |  |
| `effect/eventlog/EventLogEncryption` | Cryptographic service for encrypted event-log replication. |  |
| `effect/eventlog/EventLogMessage` | Defines protocol messages for event-log remote clients and servers. |  |
| `effect/eventlog/EventLogRemote` | Connects a local event log to a remote replica. |  |
| `effect/eventlog/EventLogServer` | Builds server-side handlers for the event-log remote protocol. |  |
| `effect/eventlog/EventLogServerEncrypted` | Serves encrypted event-log replication. |  |
| `effect/eventlog/EventLogServerUnencrypted` | Plaintext server implementation for the event-log remote protocol. |  |
| `effect/eventlog/EventLogSessionAuth` | Signs and verifies event-log session authentication payloads. |  |
| `effect/eventlog/EventRow` | Mutable rows that converge across event-log replicas. |  |
| `effect/eventlog/SqlEventJournal` | SQL-backed event journal with per-remote upload checkpoints. |  |
| `effect/eventlog/SqlEventLogServerEncrypted` | Stores encrypted event-log server state in SQL. |  |
| `effect/eventlog/SqlEventLogServerUnencrypted` | SQL-backed storage for unencrypted event-log servers. |  |
| `effect/persistence/KeyValueStore` | Provides effectful key/value storage for persistence backends. |  |
| `effect/persistence/Persistable` | Describes request values whose results can be persisted. |  |
| `effect/persistence/PersistedCache` | Combines in-memory caching with durable storage for `Persistable` requests. |  |
| `effect/persistence/PersistedQueue` | Stores schema-encoded queue work in persistent storage. |  |
| `effect/persistence/Persistence` | Stores encoded results for `Persistable` requests. |  |
| `effect/persistence/RateLimiter` | Coordinates rate limits through shared persistent storage. |  |
| `effect/persistence/Redis` | Redis support shared by persistence modules. |  |
| `effect/persistence/StorageManager` | Storage quota and persistence for client-side Effect programs. |  |
| `effect/schema/Model` | Defines schema-backed domain models with separate database and JSON shapes. |  |
| `effect/sql/Migrator` | Runs SQL migrations with `SqlClient`. |  |
| `effect/sql/MigratorFileSystem` | Loads SQL migrations by reading a directory. |  |
| `effect/sql/SqlClient` | Main SQL client service for tagged-template queries. |  |
| `effect/sql/SqlConnection` | Low-level SQL connection contract used by driver integrations. |  |
| `effect/sql/SqlError` | Defines structured failures for SQL clients and driver integrations. |  |
| `effect/sql/SqlModel` | Builds SQL repositories and request resolvers from Effect schema models. |  |
| `effect/sql/SqlResolver` | Schema-aware `RequestResolver` helpers for SQL-backed data loading. |  |
| `effect/sql/SqlSchema` | Wraps SQL execution callbacks with request encoding and result decoding. |  |
| `effect/sql/SqlStream` | Low-level helpers for adapting push-based SQL row sources into Effect streams. |  |
| `effect/sql/Statement` | Low-level SQL statement and fragment primitives. |  |
| `effect/ui/QueryPersistence` | Persists `persist: true` query Successes to a `KeyValueStore` and restores them into the next cache so reloads show the last data while refetching, including offline. |  |
