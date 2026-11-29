# Effect module index: distributed (cluster, workflow, workers)

Generated from effect 4.1.7 by `bun run beep effect-idioms index --write`. Do not edit by hand.

| Module | Summary | Repo home |
| --- | --- | --- |
| `@effect/platform-browser` | Platform specific implementations for the browser |  |
| `@effect/platform-bun` | Platform specific implementations for the Bun runtime |  |
| `@effect/platform-node` | Platform specific implementations for the Node.js runtime |  |
| `@effect/platform-node-shared` | Unified interfaces for common platform-specific services |  |
| `effect/HashRing` | Assigns string inputs to nodes with weighted consistent hashing. |  |
| `effect/cluster/ClusterCron` | Runs recurring cron jobs through cluster sharding. |  |
| `effect/cluster/ClusterError` | Defines the structured errors used by the unstable cluster runtime. |  |
| `effect/cluster/ClusterMetrics` | Standard metric definitions used by the unstable cluster runtime. |  |
| `effect/cluster/ClusterSchema` | The `ClusterSchema` module collects the annotations that add cluster behavior to RPC protocols and entity definitions. |  |
| `effect/cluster/ClusterWorkflowEngine` | The cluster workflow engine runs durable workflows on top of cluster sharding and message storage. |  |
| `effect/cluster/DeliverAt` | The `DeliverAt` module defines the protocol used by cluster message payloads that carry their own scheduled delivery time. |  |
| `effect/cluster/Entity` | Defines addressable entity types for Effect Cluster. |  |
| `effect/cluster/EntityAddress` | The `EntityAddress` module defines the value used to locate an entity within a cluster. |  |
| `effect/cluster/EntityId` | The `EntityId` module defines the branded string used to identify one entity instance within an entity type. |  |
| `effect/cluster/EntityProxy` | Derives RPC and HTTP API surfaces from clustered entities. |  |
| `effect/cluster/EntityProxyServer` | Serves the proxy APIs generated from clustered entities. |  |
| `effect/cluster/EntityResource` | Keeps resources available across cluster entity restarts. |  |
| `effect/cluster/EntityType` | The `EntityType` module defines the branded string used to identify a kind of entity in an Effect cluster. |  |
| `effect/cluster/Envelope` | Defines the transport envelopes exchanged by cluster entities. |  |
| `effect/cluster/HttpRunner` | Connects cluster runner RPCs to HTTP and WebSocket transports. |  |
| `effect/cluster/K8sHttpClient` | HTTP client support for talking to the Kubernetes API from code running inside a cluster. |  |
| `effect/cluster/K8sTypes` | Kubernetes resource types used by the cluster helpers. |  |
| `effect/cluster/MachineId` | Branded integer identifiers for cluster runners. |  |
| `effect/cluster/Message` | Defines the message shapes moved through Effect Cluster. |  |
| `effect/cluster/MessageRetention` | Deletes a persisted cluster entity's completed requests from message storage once they are older than a retention. |  |
| `effect/cluster/MessageStorage` | Stores Effect Cluster messages and replies behind a pluggable backend. |  |
| `effect/cluster/Reply` | Defines reply values produced by clustered RPC execution. |  |
| `effect/cluster/Runner` | Cluster runner metadata for processes that can host entity shards. |  |
| `effect/cluster/RunnerAddress` | Network addresses for locating cluster runners. |  |
| `effect/cluster/RunnerHealth` | Checks whether cluster runners should be treated as alive. |  |
| `effect/cluster/RunnerServer` | Provides server-side layers for the cluster runner protocol. |  |
| `effect/cluster/RunnerStorage` | Stores runner registration and shard-lock state for cluster sharding. |  |
| `effect/cluster/Runners` | Handles communication between Effect Cluster runners. |  |
| `effect/cluster/ShardId` | The `ShardId` module models the address of a shard inside an Effect Cluster shard group. |  |
| `effect/cluster/Sharding` | Runs shard ownership and message routing for Effect Cluster. |  |
| `effect/cluster/ShardingConfig` | Configures how an Effect Cluster runner participates in sharding. |  |
| `effect/cluster/ShardingRegistrationEvent` | The `ShardingRegistrationEvent` module models the live notifications emitted by `Sharding` when the local runner registers an entity handler or singleton. |  |
| `effect/cluster/SingleRunner` | Single-process cluster layer for durable entities and workflows. |  |
| `effect/cluster/Singleton` | Register effects that should have one active owner in an Effect cluster. |  |
| `effect/cluster/SingletonAddress` | The `SingletonAddress` module models the runtime address assigned to a cluster singleton registration. |  |
| `effect/cluster/Snowflake` | Creates compact, sortable identifiers for cluster messages and runtime events. |  |
| `effect/cluster/SocketRunner` | Runs cluster runner RPCs over a socket transport. |  |
| `effect/cluster/SqlMessageStorage` | Persists cluster mailbox messages and replies in SQL. |  |
| `effect/cluster/SqlRunnerStorage` | Stores cluster runner registration and shard ownership in SQL. |  |
| `effect/cluster/TestRunner` | The `TestRunner` module assembles the smallest cluster runtime useful in tests: `Sharding` backed by in-memory message storage, in-memory runner storage, no-op runner transport, and always-healthy runner checks. |  |
| `effect/rpc/RpcWorker` | Initial messages for worker-backed RPC protocols. |  |
| `effect/workers/SharedMemory` | Typed arrays in shared memory, for passing data to workers without copying. |  |
| `effect/workers/Transferable` | Marks encoded worker message fields that should move through `postMessage` as transfer-list entries. |  |
| `effect/workers/Worker` | Client-side worker primitives shared by browser, Node, and Bun adapters. |  |
| `effect/workers/WorkerError` | Typed error model for worker APIs. |  |
| `effect/workers/WorkerRunner` | Worker-side primitives for worker-like runtimes. |  |
| `effect/workflow/Activity` | Defines named effects whose results can be stored by a workflow engine. |  |
| `effect/workflow/DurableClock` | Durable timers for workflow sleeps. |  |
| `effect/workflow/DurableDeferred` | Defines named wait points for durable workflow executions. |  |
| `effect/workflow/DurableQueue` | Durable workflow queues delegate work to persisted background workers and resume the waiting workflow with the worker result. |  |
| `effect/workflow/Workflow` | Defines typed durable workflows. |  |
| `effect/workflow/WorkflowEngine` | Defines workflow engine services and an in-memory implementation. |  |
| `effect/workflow/WorkflowProxy` | RPC and HTTP API definitions for workflows. |  |
| `effect/workflow/WorkflowProxyServer` | Server-side layers for workflow proxy APIs. |  |
